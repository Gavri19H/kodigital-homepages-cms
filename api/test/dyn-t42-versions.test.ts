import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { fixedSessions, startVersions, type Versions, type Copy } from "./helpers/t42-versions";

const cases = [
  { split: "25/75", winner: "B", screen: "Blue", loser: "A" },
  { split: "50/50", winner: "A", screen: "Red", loser: "B" },
  { split: "Z/B", winner: "Z", screen: "Red", loser: "B" },
  { split: "draft", winner: "B", screen: "Blue", loser: "A" },
] as const;

const blueLocks = { Door: true, Red: false, Blue: true };
const redLocks = { Door: true, Red: true, Blue: false };

// "A/B test stopped." by itself names neither version.
function namesWinner(sentence: string, winner: string) {
  const names = sentence.replace(/\bA\s*\/\s*B\b/g, "").match(/\b[ABZ]\b/g) ?? [];
  expect.soft([...new Set(names)], sentence).toEqual([winner]);
}

function switchQuestion(questions: string[]) {
  expect.soft(questions).toHaveLength(1);
  const words = (questions[0] ?? "").replace(/\bA\s*\/\s*B\b/g, "");
  expect.soft(words).toMatch(/\bB\b[\s\S]*\bA\b|\bA\b[\s\S]*(?:instead of|replac\w*|from)[\s\S]*\bB\b/);
}

describe.each([390, 1280])("T42 at %i", width => {
  let versions: Versions;
  beforeAll(async () => { versions = await startVersions(width); }, 120_000);
  afterEach(async () => { await versions?.closeEditors(); }, 30_000);
  afterAll(async () => { await versions?.close(); }, 60_000);

  for (const { split, winner, screen, loser } of cases) {
    const row = (n: number) => split === "draft" ? 5 : split === "25/75" ? n : 4;
    let fixture: Promise<Copy>;
    const setup = () => fixture ??= versions.stopped(split);
    it(`T42.1.${row(1)} ${split} direct and fast visitors get ${winner}`, async () => {
      const copy = await setup();
      for (const lane of ["direct", "fast"] as const) {
        const seen = await copy.visit(lane);
        expect.soft(seen.pages, lane).toEqual(["Door", screen]);
        expect.soft(seen.attempts, lane).toEqual([{ vid: copy.ids[winner], status: 200 }]);
        if (lane === "fast") expect.soft(seen.pick).toBe(copy.ids[winner]);
      }
    }, 180_000);
    it(`T42.1.${row(2)} ${split} public config and attempt exclude ${loser}`, async () => {
      const copy = await setup();
      expect.soft(await copy.config(winner)).toEqual({ status: 200, pages: ["Door", screen] });
      expect.soft((await copy.config(loser)).status).toBe(404);
      expect.soft(await copy.attempt(loser)).toBe(404);
    }, 180_000);
    it(`T42.1.${row(3)} ${split} saved names`, async () => {
      expect(await (await setup()).locks()).toEqual(screen === "Blue" ? blueLocks : redLocks);
    }, 180_000);
  }

  it("T42.1.6 running 0/100 locks only Door and Blue", async () => {
    const copy = await versions.stopped("25/75");
    await copy.restart();
    await copy.save(0);
    expect(await copy.reload()).toEqual([0, 100]);
    expect(await copy.locks()).toEqual(blueLocks);
  }, 180_000);

  it("T42.1.7 disabling the only site link frees every name", async () => {
    const copy = await versions.stopped("25/75");
    await copy.disable();
    expect(await copy.locks()).toEqual({ Door: false, Red: false, Blue: false });
  }, 180_000);

  for (const { split, winner, screen } of cases) {
    if (split === "draft") continue;
    it(`T42.2.1 stop ${split} names and serves ${winner}`, async () => {
      const copy = await versions.stopped(split);
      await copy.restart();
      const sentence = await copy.stop();
      namesWinner(sentence, winner);
      await copy.reload();
      const seen = await copy.visit("direct");
      expect.soft(seen.pages).toEqual(["Door", screen]);
      expect(seen.attempts).toEqual([{ vid: copy.ids[winner], status: 200 }]);
    }, 180_000);
  }

  it("T42.2.2 cancelling B to A leaves shares alone", async () => {
    const copy = await versions.stopped("25/75");
    const result = await copy.save(80, "cancel");
    switchQuestion(result.questions);
    expect.soft(result.writes).toBe(0);
    expect(await copy.reload()).toEqual([25, 75]);
  }, 180_000);

  async function repeatSave() {
    const copy = await versions.stopped("25/75");
    const result = await copy.save(80, "repeat while pending");
    const shares = await copy.reload();
    return { ...result, shares, copy };
  }
  let repeated: ReturnType<typeof repeatSave>;
  const sameSave = () => repeated ??= repeatSave();

  it("T42.2.3 confirming the switch from B to A names A and sends visitors to Red", async () => {
    const result = await sameSave();
    switchQuestion(result.atFirstPress);
    namesWinner(result.sentence, "A");
    expect.soft(result.shares).toEqual([80, 20]);
    const seen = await result.copy.visit("direct");
    expect.soft(seen.pages).toEqual(["Door", "Red"]);
    expect(seen.attempts).toEqual([{ vid: result.copy.ids.A, status: 200 }]);
  }, 180_000);

  it("T42.2.4 another press before the reply leaves one question and one write", async () => {
    const result = await sameSave();
    expect.soft(result.questions).toHaveLength(1);
    expect(result.writes).toBe(1);
  }, 180_000);

  it("T42.2.5 saving 10/90 names B", async () => {
    const copy = await versions.stopped("25/75");
    const result = await copy.save(10);
    namesWinner(result.sentence, "B");
    expect(await copy.reload()).toEqual([10, 90]);
  }, 180_000);
});

// Entire document response and the public id in the browser's attempt request, recorded
// in memory at b756fbf1b714a4ae88dbae8b422664f596614fb6. Only the two pieces of T455 (helpers/recorded-page.ts withoutFirstMoment; of these the pages here hold the early script) and the names of the three page scripts it changed (helpers/t42-versions.ts underOldNames) are undone.
// 29 Dec: recorded anew, only the names of variables in the packed page scripts changed (with the older packs.generated.ts the old values stand).
it.each([390, 1280])("T42.2.6 fixed sessions at %i preserve single A and both running arms", async width => {
  const samples = await fixedSessions(width);
  const expected = [
    ["Red", "lgn_00000000000000000000000001", "67cce074889313f1a38aafdb4887d573e82131c2bbdc2ab4b7c40d20b15e4a1f"],
    ["Red", "lgn_00000000000000000000000002", "969ffa135e9fa30d95c8c4b14c55983a6093d0663c4aa4e86bf186aad006242c"],
    ["Blue", "lgn_00000000000000000000000003", "714215441720dfac4f75cc18a8a234f5737d354fa97a8c5d04a7d5575f1f9b9a"],
  ] as const;
  for (const [i, sample] of samples.entries()) {
    const [screen, vid, html] = expected[i]!;
    expect.soft(sample.attempts).toEqual([{ vid, status: 200 }]);
    expect.soft(sample.pages).toEqual(["Door", screen]);
    expect.soft(sample.html, vid).toBe(html);
  }
}, 180_000);
