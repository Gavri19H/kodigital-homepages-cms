// T32.1 — a new attempt after a reload can still be the same visit.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { openStage, type Funnel, type Seen, type Stage, type Try, type Visitor } from "./helpers/dyn-t14-stage";

let stage: Stage;
const visitors: Visitor[] = [];
beforeAll(async () => { stage = await openStage(); }, 60_000);
afterEach(async () => { await Promise.all(visitors.splice(0).map(v => v.close())); });
afterAll(async () => { await stage?.close(); }, 30_000);

async function setup(row: number, engine: "older" | "newer" = "newer") {
  const email = `t32-${row}-${engine}@example.com`;
  const other = `t32-other-${row}@example.com`;
  const f = await stage.funnel({
    partners: ["A", "B", "C"], engine, answerAfterMs: row === 2 ? 2000 : 0,
    choices: row === 3 || row === 7 ? { email, other, preselected: row === 7 } : undefined
  });
  const v = await stage.visitor(f, email);
  visitors.push(v);
  return { f, v, email, other };
}

async function checkLead(f: Funnel, ...answers: string[]) {
  await stage.quiet();
  expect.soft(f.partnerAnswers(), "answers delivered to each partner, in order").toEqual({ A: answers, B: answers, C: answers });
  expect.soft(await f.auctionsInLog(), "auctions in the result log").toBe(answers.length);
}

function offers(seen: Seen, number = 1) {
  expect.soft(seen.fromTryOfA, "which partner response supplied the visible offers").toEqual([number]);
  expect.soft(seen.hasCardOfB).toBe(true);
  expect(seen.clickLinks.length).toBeGreaterThanOrEqual(2);
}

function result(t: Try) {
  expect(t.serverStatus).toBe(200);
  const r = JSON.parse(t.answer!);
  expect(r.auction_result_id).toBeTruthy();
  expect(r.banners.length).toBeGreaterThanOrEqual(2);
  return r.auction_result_id as string;
}

async function lost(v: Visitor, f: Funnel, email: string, untouched = false) {
  v.line.plan("lose every answer");
  if (untouched) await v.pressContinue();
  else await v.answerAndContinue();
  expect(await v.seesErrorSentence()).not.toBe("");
  expect(v.line.tries.length).toBeGreaterThan(1);
  const first = result(v.line.tries[0]!);
  for (const t of v.line.tries) {
    expect(t.fate).toBe("answer lost");
    expect(result(t)).toBe(first);
  }
  await checkLead(f, email);
}

async function again(v: Visitor, options: { newVisit?: boolean; other?: string; cut?: boolean; manual?: boolean } = {}) {
  const first = v.line.tries[0]!, n = v.line.tries.length;
  if (options.newVisit) await v.deleteSid();
  await v.reload(options.cut ? 500 : undefined);
  if (options.manual) v.line.plan(["by hand"]);
  await v.answerAndContinue({ email: options.other });
  const next = v.line.tries[n]!;
  expect(first.sid).toBeTruthy();
  expect(next.sid).toBeTruthy();
  if (options.newVisit) expect(next.sid).not.toBe(first.sid);
  else expect(next.sid).toBe(first.sid);
  expect(first.body.session_id).toBe(first.sid);
  expect(next.body.session_id).toBe(next.sid);
  expect(next.body.answers.email.value).toBe(options.other ?? first.body.answers.email.value);
  expect(next.body.funnel_attempt_id).toBeTruthy();
  expect(next.body.funnel_attempt_id).not.toBe(first.body.funnel_attempt_id);
  return next;
}

describe("T32.1 — reload and Continue", { timeout: 30_000 }, () => {
  for (const engine of ["older", "newer"] as const) {
    it(`1 — ${engine}: even the last reply was lost`, async () => {
      const { v, f, email } = await setup(1, engine);
      await lost(v, f, email);
      const next = await again(v);
      offers(await v.seesOffers());
      await checkLead(f, email);
      expect(result(next)).toBe(result(v.line.tries[0]!));
    });

    it(`6 — ${engine}: the offers were already on screen`, async () => {
      const { v, f, email } = await setup(6, engine);
      await v.answerAndContinue();
      offers(await v.seesOffers());
      await checkLead(f, email);
      const next = await again(v);
      offers(await v.seesOffers());
      await checkLead(f, email);
      expect(result(next)).toBe(result(v.line.tries[0]!));
    });
  }

  it("2 — reload while all three partners are working", async () => {
    const { v, f, email } = await setup(2);
    await v.answerAndContinue();
    const next = await again(v, { cut: true });
    const first = v.line.tries[0]!;
    expect(first.fate).toBe("cut");
    expect(first.atCut).toEqual({ asked: ["A", "B", "C"], answered: [] });
    expect(next.partnersAnsweredAtArrival).toEqual([]);
    offers(await v.seesOffers());
    await checkLead(f, email);
    result(next);
  });

  it("3 — changing the choice sends the new answer to each partner", async () => {
    const { v, f, email, other } = await setup(3);
    await lost(v, f, email);
    const next = await again(v, { other });
    offers(await v.seesOffers(), 2);
    await checkLead(f, email, other);
    expect(result(next)).not.toBe(result(v.line.tries[0]!));
  });

  it("4 — none of the first page's requests reached the server", async () => {
    const { v, f, email } = await setup(4);
    v.line.plan("never arrive");
    await v.answerAndContinue();
    expect(await v.seesErrorSentence()).not.toBe("");
    expect([...new Set(v.line.fates())]).toEqual(["never arrived"]);
    await checkLead(f);
    await again(v);
    offers(await v.seesOffers());
    await checkLead(f, email);
  });

  it("5 — deleting only ko_sid starts another visit", async () => {
    const { v, f, email } = await setup(5);
    await lost(v, f, email);
    const next = await again(v, { newVisit: true });
    offers(await v.seesOffers(), 2);
    await checkLead(f, email, email);
    expect(result(next)).not.toBe(result(v.line.tries[0]!));
  });

  it("7 — tapping the same preselected choice is still the same answer", async () => {
    const { v, f, email } = await setup(7);
    await lost(v, f, email, true);
    const next = await again(v);
    expect(v.line.tries[0]!.body.answers.email.answer_source).toBe("default_applied");
    expect(next.body.answers.email.answer_source).toBe("user_confirmed_default");
    offers(await v.seesOffers());
    await checkLead(f, email);
    expect(result(next)).toBe(result(v.line.tries[0]!));
  });

  it("8 — authenticate the new request before returning any old offers", async () => {
    const { v, f, email } = await setup(8);
    await lost(v, f, email);
    const next = await again(v, { manual: true });
    const token = next.body.signed_config_token;
    expect(token).toBeTruthy();
    const changed = stage.changedTokens(token).at(-1)!;
    expect(changed).not.toBe(token);
    const bad = await stage.sendByHand(next, { ...next.body, signed_config_token: changed });
    expect(bad.status).toBe(422);
    expect(stage.offersIn(bad.text)).toEqual([]);
    await checkLead(f, email);
    const good = await stage.sendByHand(next, next.body);
    expect(good.status).toBe(200);
    offers(await v.seesOffers());
    await checkLead(f, email);
    expect(result(next)).toBe(result(v.line.tries[0]!));
    expect(JSON.parse(good.text).banners).toEqual(JSON.parse(v.line.tries[0]!.answer!).banners);
  });

  it("9 — concurrent visitors with identical answers get their own auctions and links", async () => {
    const { v, f, email } = await setup(9);
    const w = await stage.visitor(f, email);
    visitors.push(w);
    stage.meet([v, w]);
    await Promise.all([v.answerAndContinue(), w.answerAndContinue()]);
    const [a, b] = await Promise.all([v.seesOffers(), w.seesOffers()]);
    expect(v.line.sameAnswersAs(w.line)).toBe(true);
    const left = v.line.tries[0]!, right = w.line.tries[0]!;
    expect(left.sid).toBeTruthy();
    expect(right.sid).toBeTruthy();
    expect(left.sid).not.toBe(right.sid);
    expect(left.body.session_id).toBe(left.sid);
    expect(right.body.session_id).toBe(right.sid);
    expect(result(left)).not.toBe(result(right));
    expect([a.fromTryOfA, b.fromTryOfA].sort()).toEqual([[1], [2]]);
    for (const seen of [a, b]) offers(seen, seen.fromTryOfA[0]);
    expect(a.clickLinks).toHaveLength(b.clickLinks.length);
    expect(a.clickLinks.filter((link) => b.clickLinks.includes(link))).toEqual([]);
    await checkLead(f, email, email);
  });
});
