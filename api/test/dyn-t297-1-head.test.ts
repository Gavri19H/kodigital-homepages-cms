// T297.1: the head of an auction stands in one row on the phone: ‹, the name, both tabs and Save (S0:AUCTION-HEAD-PHONE).
// Written from the page of the order alone, before any product code was read. Every test stands alone in a world of its own.
import { describe, expect, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { AUCTION, LONG, picture, withEvidence, world, type Here, type World } from "./helpers/dyn-t249";
import { tell } from "./helpers/dyn-t257";
import { open, top, type State } from "./helpers/dyn-t290";
import { around, back, headFaults, line, longWorld, measure, older, plantAll, toAuction } from "./helpers/dyn-t297";

const FROM = "[S0:AUCTION-HEAD-PHONE]";
type View = State | "auction";
async function trial(name: string, width: number, state: View, long: boolean, run: (h: Here, w: World) => Promise<string[]>) {
  const w = await world({ full: true });
  try {
    const mine = long ? await longWorld(w) : w, h = await open(mine, width, state === "auction" ? "offer-rules" : state); if (state === "auction") await toAuction(h);
    await withEvidence(h.p, `${name}-${width}`, async () => { const wrong = await run(h, w); tell(`T297 | ${name} | ${width} | ${wrong.length ? "WRONG: " + wrong.join(" || ") : "ok"}`); expect(wrong, `T297.1 ${name} at ${width}`).toEqual([]); });
  } finally { await w.close(); }
}
const head = (state: View, width: number, long = false) => trial(`row-${long ? 2 : 1}-${state}`, width, state, long, async h => {
  if (state === "auction" && !long) await picture(h.p, "auction"); if (state === "offer-rules" && long) await picture(h.p, "FULLEST");
  const { head: saw, faults } = await headFaults(h.p, width, long ? LONG : AUCTION); tell(`T297 | head | ${state}${long ? " LONG" : ""} | ${width} | ${line(saw)}`);
  const wrong = faults.map(f => f.says); if (!long && saw.at.back) wrong.push(...await back(h)); return wrong;
});
const design = (state: State, width: number) => trial(`design-${state}`, width, state, false, async ({ p }, w) => {
  await picture(p, state); const mine = await measure(p, state, width), all = [...mine, ...await around(p, mine)]; await top(p);
  for (const f of all.filter(older)) tell(`T297 | OLDER | ${state} ${width} | ${f.rule}: ${f.says.replace(/^OLDER /, "").replace(/\s+/g, " ").slice(0, 220)}`);
  // LONG is asked on the phone only; on the wide page this trial takes its picture
  if (state === "offer-rules" && width !== 390) await picture((await open(await longWorld(w), width, state)).p, "FULLEST");
  return all.filter(f => !older(f)).map(f => `${f.rule}: ${f.says}`);
});

describe.skipIf(!hasSqlite).each([390, 1280])("%ipx", width => {
  it(`T297.1 row 1 Offer rules with its rules: the head, box by box ${FROM}`, () => head("offer-rules", width));
  it(`T297.1 row 1 Offer rules, a list that isn't loaded: the head, box by box ${FROM}`, () => head("offer-rules-not-loaded", width));
  it(`T297.1 row 1 Offer rules, no Variant picked: the head, box by box ${FROM}`, () => head("offer-rules-none", width));
  it(`T297.1 row 1 the page Auction: the head, box by box ${FROM}`, () => head("auction", width));
  it.runIf(width === 390)(`T297.1 row 2 LONG on Offer rules: the same row, the name with … and its title ${FROM}`, () => head("offer-rules", width, true));
  it.runIf(width === 390)(`T297.1 row 2 LONG on the page Auction: the same row, the name with … and its title ${FROM}`, () => head("auction", width, true));
  it("T297.1 design offer-rules: the measured rules, the head too [DESIGN.md]", () => design("offer-rules", width));
  it("T297.1 design offer-rules-not-loaded: the measured rules, the head too [DESIGN.md]", () => design("offer-rules-not-loaded", width));
  it("T297.1 design offer-rules-none: the measured rules, the head too [DESIGN.md]", () => design("offer-rules-none", width));
  it("T297.1 design planted faults: each of the eight rules goes red on offer-rules [DESIGN.md]", () => trial("planted", width, "offer-rules", false, ({ p }) => plantAll(p, width)));
});
