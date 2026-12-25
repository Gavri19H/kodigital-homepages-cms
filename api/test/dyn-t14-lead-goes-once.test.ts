/**
 * T14.1: the answer to the offers request gets lost, the page asks again, the lead goes once.
 * The contract line: "The same lead goes to the same partner once per visit".
 *
 * Partners (made up, every request logged):
 *   A  answers with a list of offers and its own bids; its answer number n names its offers "... n.1", "... n.2",
 *      so what a visitor sees tells which try it came from.
 *   B  a "Provider request" with a fixed bid and its own card.
 *   C  a CPL offer, "send only", any OK reply, fixed bid $30.
 *
 * "Lost" = the server gets the request to /lg/auction and works it off, the page gets no answer.
 * "Cut"  = the connection to the server goes; what the server did not hand to waitUntil stops.
 *
 * No wait here hangs on a fixed time: each one is for something named that has arrived.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openStage, recordedAnswer, type Stage } from './helpers/dyn-t14-stage';

const LONG = 280_000;
let stage: Stage;

beforeAll(async () => {
  stage = await openStage();
}, LONG);
afterAll(async () => {
  await stage?.close();
}, LONG);

const ONCE = { A: 1, B: 1, C: 1 };

describe("T14.1 The offers request is asked twice, the lead goes once", () => {
  it('row 1: the first answer is lost after the partners have answered', async () => {
    const funnel = await stage.funnel({ partners: ['A', 'B', 'C'], answerAfterMs: 300 });
    const visitor = await stage.visitor(funnel, 'row1@example.com');
    visitor.line.plan(['lose the answer']);
    await visitor.answerAndContinue();
    const seen = await visitor.seesOffers();
    await stage.quiet();
    await visitor.picture('row-1');

    // The row really happened: the first try was worked off and lost, the page asked again by itself.
    expect(visitor.line.fates().slice(0, 2)).toEqual(['answer lost', 'answered']);
    expect(visitor.line.tries[0]!.serverStatus).toBe(200);
    expect(visitor.presses()).toBe(1);
    // What the row asks.
    expect.soft(funnel.leadsAt('row1@example.com'), 'requests with this lead, per partner').toEqual(ONCE);
    expect.soft(seen.fromTryOfA, "A's offers on the page come from its answer number").toEqual([1]);
    expect.soft(seen.hasCardOfB, "B's card is on the page").toBe(true);
    expect.soft(await funnel.auctionsInLog(), 'auctions in the result log').toBe(1);
  }, LONG);

  it('row 2: the partners need 2 seconds, the connection to the server is cut after 200 ms, the page asks again meanwhile', async () => {
    const funnel = await stage.funnel({ partners: ['A', 'B', 'C'], answerAfterMs: 2000 });
    const visitor = await stage.visitor(funnel, 'row2@example.com');
    visitor.line.plan(['cut after 200 ms']);
    await visitor.answerAndContinue();
    const seen = await visitor.seesOffers();
    await stage.quiet();
    await visitor.picture('row-2');

    expect(visitor.line.fates().slice(0, 2)).toEqual(['cut', 'answered']);
    // At the cut all three partners had the lead and none had answered; the second try came before they did.
    expect(visitor.line.tries[0]!.atCut).toEqual({ asked: ['A', 'B', 'C'], answered: [] });
    expect(visitor.line.tries[1]!.partnersAnsweredAtArrival, 'the first try still runs').toEqual([]);
    expect(visitor.presses()).toBe(1);
    expect.soft(funnel.leadsAt('row2@example.com'), 'requests with this lead, per partner').toEqual(ONCE);
    expect.soft(seen.fromTryOfA, "A's offers on the page come from its answer number").toEqual([1]);
    expect.soft(seen.hasCardOfB, "B's card is on the page").toBe(true);
    expect.soft(await funnel.auctionsInLog(), 'auctions in the result log').toBe(1);
  }, LONG);

  it('row 3: only C is in the auction, the first answer is lost', async () => {
    const funnel = await stage.funnel({ partners: ['C'], answerAfterMs: 300 });
    const visitor = await stage.visitor(funnel, 'row3@example.com');
    visitor.line.plan(['lose the answer']);
    await visitor.answerAndContinue();
    const banner = await visitor.seesThankYou();
    await stage.quiet();
    await visitor.picture('row-3');

    expect(visitor.line.fates().slice(0, 2)).toEqual(['answer lost', 'answered']);
    expect(visitor.line.tries[0]!.serverStatus).toBe(200);
    expect(visitor.presses()).toBe(1);
    expect.soft(funnel.leadsAt('row3@example.com'), 'requests with this lead, per partner').toEqual({ C: 1 });
    expect.soft(banner, "C's thank-you banner").toContain(funnel.thankYouOfC);
    expect.soft(await funnel.leadsBooked(), 'leads booked, with their money').toEqual([{ partner: 'C', usd: 30 }]);
  }, LONG);

  it('row 4: all tries are lost, the page shows its error sentence, Continue pressed again with nothing changed', async () => {
    const funnel = await stage.funnel({ partners: ['A', 'B', 'C'], answerAfterMs: 300 });
    const visitor = await stage.visitor(funnel, 'row4@example.com');
    visitor.line.plan('lose every answer');
    await visitor.answerAndContinue();
    const sentence = await visitor.seesErrorSentence();
    const lostTries = visitor.line.fates();
    await stage.quiet();
    await visitor.picture('row-4-error');
    visitor.line.plan([]);
    await visitor.pressContinue();
    const seen = await visitor.seesOffers();
    await stage.quiet();
    await visitor.picture('row-4');

    expect(sentence.length).toBeGreaterThan(0);
    expect(lostTries.length, 'the page asked more than once by itself').toBeGreaterThan(1);
    expect(new Set(lostTries)).toEqual(new Set(['answer lost']));
    expect(visitor.line.tries[0]!.serverStatus).toBe(200);
    expect(visitor.line.fates().length, 'the second press asked again').toBeGreaterThan(lostTries.length);
    expect(visitor.presses()).toBe(2);
    expect.soft(funnel.leadsAt('row4@example.com'), 'requests with this lead, per partner').toEqual(ONCE);
    expect.soft(seen.fromTryOfA, "A's offers on the page come from its answer number").toEqual([1]);
    expect.soft(seen.hasCardOfB, "B's card is on the page").toBe(true);
    expect.soft(await funnel.auctionsInLog(), 'auctions in the result log').toBe(1);
  }, LONG);

  it('row 5: the first request never reaches the server', async () => {
    const funnel = await stage.funnel({ partners: ['A', 'B', 'C'], answerAfterMs: 300 });
    const visitor = await stage.visitor(funnel, 'row5@example.com');
    visitor.line.plan(['never arrives']);
    await visitor.answerAndContinue();
    const seen = await visitor.seesOffers();
    await stage.quiet();
    await visitor.picture('row-5');

    expect(visitor.line.fates()).toEqual(['never arrived', 'answered']);
    expect(visitor.presses()).toBe(1);
    expect.soft(funnel.leadsAt('row5@example.com'), 'requests with this lead, per partner').toEqual(ONCE);
    expect.soft(seen.fromTryOfA).toEqual([1]);
    expect.soft(seen.hasCardOfB, "B's card is on the page").toBe(true);
    expect.soft(await funnel.auctionsInLog(), 'auctions in the result log').toBe(1);
  }, LONG);

  it('row 6: two visitors with the same answers at the same moment', async () => {
    const funnel = await stage.funnel({ partners: ['A', 'B', 'C'], answerAfterMs: 300 });
    const one = await stage.visitor(funnel, 'row6@example.com');
    const two = await stage.visitor(funnel, 'row6@example.com');
    // Neither request is let through to the server before the other one is there too.
    stage.meet([one, two]);
    await Promise.all([one.answerAndContinue(), two.answerAndContinue()]);
    const [seenByOne, seenByTwo] = await Promise.all([one.seesOffers(), two.seesOffers()]);
    await stage.quiet();
    await one.picture('row-6-one');
    await two.picture('row-6-two');

    expect(one.line.fates()).toEqual(['answered']);
    expect(two.line.fates()).toEqual(['answered']);
    expect(one.line.sameAnswersAs(two.line), 'both sent the same answers').toBe(true);
    expect.soft(funnel.leadsAt('row6@example.com'), 'two visits, so two requests per partner').toEqual({ A: 2, B: 2, C: 2 });
    expect.soft(await funnel.auctionsInLog(), 'an auction each').toBe(2);
    // Each sees one answer of A, and not the one the other sees.
    expect.soft(seenByOne.fromTryOfA).toHaveLength(1);
    expect.soft(seenByTwo.fromTryOfA).toHaveLength(1);
    expect.soft([...seenByOne.fromTryOfA, ...seenByTwo.fromTryOfA].sort()).toEqual([1, 2]);
    expect.soft(seenByOne.hasCardOfB && seenByTwo.hasCardOfB, "B's card for both").toBe(true);
    expect.soft(seenByOne.clickLinks.length).toBeGreaterThan(0);
    expect.soft(seenByTwo.clickLinks.length).toBe(seenByOne.clickLinks.length);
    expect.soft(seenByOne.clickLinks.filter((l) => seenByTwo.clickLinks.includes(l)), 'click links both have').toEqual([]);
  }, LONG);

  it('row 7: nothing is lost, Continue pressed twice within 300 ms', async () => {
    const funnel = await stage.funnel({ partners: ['A', 'B', 'C'], answerAfterMs: 300 });
    const visitor = await stage.visitor(funnel, 'row7@example.com');
    await visitor.answerAndContinue({ twice: true });
    const seen = await visitor.seesOffers();
    await stage.quiet();
    await visitor.picture('row-7');

    expect(visitor.presses()).toBe(2);
    expect(visitor.msBetweenPresses()).toBeLessThan(300);
    expect(new Set(visitor.line.fates())).toEqual(new Set(['answered']));
    expect.soft(funnel.leadsAt('row7@example.com'), 'requests with this lead, per partner').toEqual(ONCE);
    expect.soft(seen.fromTryOfA).toEqual([1]);
    // Status and fields of the answer, as recorded at 662c1adf1 with this same case.
    expect.soft(visitor.line.answerShape(0)).toEqual(recordedAnswer());
  }, LONG);

  it("row 8: row 1's request sent again by hand with a changed signed_config_token", async () => {
    const funnel = await stage.funnel({ partners: ['A', 'B', 'C'], answerAfterMs: 300 });
    const visitor = await stage.visitor(funnel, 'row8@example.com');
    visitor.line.plan(['lose the answer']);
    await visitor.answerAndContinue();
    await visitor.seesOffers();
    await stage.quiet();
    expect(visitor.line.fates().slice(0, 2)).toEqual(['answer lost', 'answered']);

    const before = funnel.leadsAt('row8@example.com');
    const first = visitor.line.tries[0]!;
    // One letter changed in the middle of each part of the token (a last letter may carry no bits).
    const changed = stage.changedTokens(first.body.signed_config_token as string);
    expect(changed.length).toBeGreaterThan(0);
    for (const token of changed) {
      const answer = await stage.sendByHand(first, { ...first.body, signed_config_token: token });
      expect.soft(answer.status, 'status').toBe(422);
      expect.soft(stage.offersIn(answer.text), 'offers in the answer').toEqual([]);
    }
    await stage.quiet();
    expect.soft(funnel.leadsAt('row8@example.com'), 'no partner hears of it').toEqual(before);

    // The counter-check: by hand and unchanged it is answered with offers, so it was the token.
    const unchanged = await stage.sendByHand(first, first.body);
    expect.soft(unchanged.status).toBe(200);
    expect.soft(stage.offersIn(unchanged.text).length).toBeGreaterThan(0);
  }, LONG);

  // Not a row of the page; the manager asked for it: a release goes live before its migration.
  it('before the migration: the table is not there yet, a visit works as before', async () => {
    await stage.withoutTable('leadgen_auction_replies', async () => {
      const funnel = await stage.funnel({ partners: ['A', 'B', 'C'], answerAfterMs: 300 });
      const visitor = await stage.visitor(funnel, 'early@example.com');
      await visitor.answerAndContinue();
      const seen = await visitor.seesOffers();
      await stage.quiet();
      expect(visitor.line.fates()).toEqual(['answered']);
      expect.soft(funnel.leadsAt('early@example.com'), 'requests with this lead, per partner').toEqual(ONCE);
      expect.soft(seen.fromTryOfA).toEqual([1]);
      expect.soft(seen.hasCardOfB, "B's card is on the page").toBe(true);
      expect.soft(await funnel.auctionsInLog(), 'auctions in the result log').toBe(1);
      expect.soft(visitor.line.answerShape(0)).toEqual(recordedAnswer());

      // A lost answer still ends in offers, as before (the partners are asked again: there is nothing to remember it by).
      const unlucky = await stage.visitor(funnel, 'early-lost@example.com');
      unlucky.line.plan(['lose the answer']);
      await unlucky.answerAndContinue();
      expect.soft((await unlucky.seesOffers()).hasCardOfB).toBe(true);
      await stage.quiet();
      expect.soft(unlucky.line.fates()).toEqual(['answer lost', 'answered']);
    });
  }, LONG);
});
