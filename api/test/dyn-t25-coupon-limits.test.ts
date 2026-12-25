// T25: a coupon that isn't meant for a plan takes nothing off it.
// Written from the task page alone, before any product code or older test was opened.
//
//   Plan A: 4 weeks, $24.99. Plan B: 12 weeks, $59.99, renews into A. Extra offer E: every 4 weeks, $9.99.
//   Each has a product of its own at the card company. The sale list names A at $12.49, E at $4.99, badge
//   'SAVE {%}'; its coupon takes 50 % off. The stand-in card company works the amount out itself, from what it
//   was told: a coupon limited to other products is accepted and takes nothing off.
import { afterEach, describe, expect, it } from 'vitest';
import { AS_RECORDED, hasBrowser, openShop, record, type Shop, type ShopSetup, type Sight, type Visit } from './helpers/dyn-t25-shop';

const LONG = 540_000;
let shop: Shop | undefined;

async function shopWith(setup: ShopSetup): Promise<Shop> {
  shop = await openShop(setup);
  return shop;
}

afterEach(async () => {
  const done = shop;
  shop = undefined;
  if (!done) return;
  const strangers = done.strangers();
  await done.close();
  expect(strangers, 'addresses nobody named').toEqual([]);
}, 60_000);

/** What a buyer sees of the picked plan: every price on its card, the total and the button. */
function expectPlainPrice(sight: Sight, price: string, when: string): void {
  expect(
    { card: sight.cardPrices, total: sight.totalPrices, button: sight.buttonPrices, crossedOut: sight.crossedOut, badges: sight.badges },
    when,
  ).toEqual({ card: [price], total: [price], button: [price], crossedOut: [], badges: [] });
}

/** From the first moment Pay can be pressed until the press, the page never said another price. */
async function expectFromTheFirstMoment(visit: Visit, price: string): Promise<void> {
  const first = await visit.firstPayable();
  expectPlainPrice(first, price, 'the moment Pay can first be pressed');
  for (const sight of await visit.payableSights()) expectPlainPrice(sight, price, 'a later moment at which Pay can be pressed');
}

async function payOnce(visit: Visit): Promise<{ said: string[] }> {
  const said = (await visit.now()).buttonPrices;
  await visit.pressPay();
  await visit.purchaseSettled();
  return { said };
}

describe.skipIf(!hasBrowser)('T25.1 the sale', () => {
  it.each([
    ['row 1: the coupon holds only for B, A is picked: $24.99 before Pay can be pressed, and charged', 'cms'],
    ['row 2: the same, the plans come from the app account', 'account'],
  ] as const)('%s', async (_name, plansFrom) => {
    const s = await shopWith({ plansFrom, sale: { couponHoldsFor: ['B'] } });
    const visit = await s.visit();
    await expectFromTheFirstMoment(visit, '$24.99');
    const { said } = await payOnce(visit);
    expect(said).toEqual(['$24.99']);
    expect(s.charges()).toEqual([{ what: 'A', cents: 2499, currency: 'usd' }]);
  }, LONG);

  it('row 3: the coupon holds only for A: $12.49 everywhere, and one press charges it', async () => {
    const s = await shopWith({ plansFrom: 'cms', sale: { couponHoldsFor: ['A'] } });
    const visit = await s.visit();
    const first = await visit.firstPayable();
    expect(first.buttonPrices).toEqual(['$12.49']);
    expect(first.totalPrices).toEqual(['$12.49']);
    expect(first.cardPrices).toEqual(['$12.49']);
    expect([...new Set(first.crossedOut)]).toEqual(['$24.99']);
    // To the buyer of A this is the sale without a limit.
    expect(first.badges).toEqual(AS_RECORDED.noLimit.first.badges);
    await payOnce(visit);
    expect(s.charges()).toEqual([{ what: 'A', cents: 1249, currency: 'usd' }]);
  }, LONG);

  it('row 4: the coupon has no limit: as at c68ec6663', async () => {
    const s = await shopWith({ plansFrom: 'cms', sale: { couponHoldsFor: 'everything' } });
    const visit = await s.visit();
    const first = await visit.firstPayable();
    await payOnce(visit);
    if (process.env.T25_RECORD === '1') record({ first, charges: s.charges() });
    else expect({ first, charges: s.charges() }).toEqual(AS_RECORDED.noLimit);
  }, LONG);
});

describe.skipIf(!hasBrowser)('T25.1 a code from the link', () => {
  const setup: ShopSetup = { plansFrom: 'cms', sale: null, linkCode: { percentOff: 50, couponHoldsFor: ['B'] } };

  it('row 5: the code holds only for B: A stays $24.99, and one press charges that', async () => {
    const s = await shopWith(setup);
    const visit = await s.visit({ withLinkCode: true });
    await visit.pick('A');
    await visit.firstPayable('A');
    expect(s.linkCodeAsked(), 'the code from the link reached the card company').toBe(true);
    await expectFromTheFirstMoment(visit, '$24.99');
    const { said } = await payOnce(visit);
    expect(said).toEqual(['$24.99']);
    expect(s.charges()).toEqual([{ what: 'A', cents: 2499, currency: 'usd' }]);
  }, LONG);

  it('row 5: A picked, then B: B is $29.99, crossed out $59.99, and one press charges what the button says', async () => {
    const s = await shopWith(setup);
    const visit = await s.visit({ withLinkCode: true });
    await visit.pick('A');
    await expectFromTheFirstMoment(visit, '$24.99');
    await visit.pick('B');
    const b = await visit.firstPayable('B');
    expect({ card: b.cardPrices, total: b.totalPrices, button: b.buttonPrices, crossedOut: [...new Set(b.crossedOut)] })
      .toEqual({ card: ['$29.99'], total: ['$29.99'], button: ['$29.99'], crossedOut: ['$59.99'] });
    const { said } = await payOnce(visit);
    expect(said).toEqual(['$29.99']);
    expect(s.charges()).toEqual([{ what: 'B', cents: 2999, currency: 'usd' }]);
  }, LONG);
});

describe.skipIf(!hasBrowser)('T25.1 the extra offer', () => {
  it('row 6: the coupon holds only for A and B: E is never charged above what its button shows, and is charged $9.99', async () => {
    const s = await shopWith({ plansFrom: 'cms', sale: { couponHoldsFor: ['A', 'B'] }, extraOffer: true });
    const visit = await s.visit();
    await visit.firstPayable();
    await payOnce(visit);
    expect(s.charges()).toEqual([{ what: 'A', cents: 1249, currency: 'usd' }]);

    await visit.extraOfferOpen();
    const pressed: string[][] = [];
    // One press, or a second one on the new price: never a third.
    for (let press = 1; press <= 2 && !s.charges().some((c) => c.what === 'E'); press += 1) {
      pressed.push(await visit.pressExtraOffer());
      await visit.extraOfferSettled();
    }
    const forE = s.charges().filter((c) => c.what === 'E');
    // The price on the button at the press that was charged.
    expect({ onTheButton: pressed.at(-1), charged: forE }).toEqual({
      onTheButton: ['$9.99'],
      charged: [{ what: 'E', cents: 999, currency: 'usd' }],
    });
  }, LONG);
});

describe.skipIf(!hasBrowser)('T25.1 the coupon cannot be read', () => {
  it("row 7: one plain sentence, nothing charged; readable again, 'Try again' goes on", async () => {
    const s = await shopWith({ plansFrom: 'cms', sale: { couponHoldsFor: ['B'] }, couponUnreadable: true });
    const visit = await s.visit();
    // Either the checkout says it by itself, or (the page is silent on which) on the press on Pay.
    if ((await visit.sentenceOrPayable()) === 'payable') {
      await visit.pressPay();
      await visit.sentenceOrCharge();
    }
    expect(s.charges(), 'nothing is charged while the coupon cannot be read').toEqual([]);
    const said = await visit.sentences();
    expect(said).toHaveLength(1);
    // One message in plain words. What it says may end in 'Please try again.'
    expect(said[0]!.replace(/ Please try again\.$/, '')).toMatch(/^[A-Z][^.!?]*[.!?]$/);
    expect(said[0]).not.toMatch(/\b500\b|coupon|stripe|applies_to|undefined|null|error|[{}<>_]/i);

    s.couponReadableAgain();
    await visit.pressTryAgain();
    if ((await visit.payableOrCharge()) === 'payable') {
      expectPlainPrice(await visit.now(), '$24.99', "after 'Try again'");
      await payOnce(visit);
    }
    expect(s.charges()).toEqual([{ what: 'A', cents: 2499, currency: 'usd' }]);
    expect(await visit.sentences()).toEqual([]);
  }, LONG);
});
