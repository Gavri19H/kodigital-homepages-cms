import { afterAll, describe, expect, it } from "vitest";
import { settle } from "./helpers/dyn-t244-offer";
import { middle } from "./helpers/dyn-t258-new-offer";
import { all, box, empty, find, flip, list, pick, put, saveAtHead, setFold, shop, start, type World } from "./helpers/dyn-t282";
import { redLines } from "./helpers/dyn-t282-refused-offer";
import { lookAt, plantAll, SCREEN, shoot, shootDown, split, top, type State } from "./helpers/dyn-t282d";

// T282 rows 1 and 2, the pictures and the design rules of New product offer. Expected values are the page's, never the build's.
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
const LONG = 150_000, SOURCE = "[S0:NEW-OFFER-LAYOUT]";

// ---- SET-UP: EMPTY, LIST and ALL are the rows' own (helpers/dyn-t282.ts); FOLD is row 4's second press,
// SWITCH the design review's: a refusal that belongs to a switch in a closed fold.
async function toState(w: World, state: State) {
  const { page } = w;
  if (state !== "FOLD" && state !== "SWITCH") { await { EMPTY: empty, LIST: list, ALL: all }[state](w); await settle(page); return; }
  await shop(w);
  if (state === "SWITCH") {
    await pick(page, "Provider", "PayPro"); await setFold(page, "Codes", true); await flip(page, "Any promo code", true); await setFold(page, "Codes", false);
    await (await saveAtHead(page)).click();
    await expect.poll(async () => (await redLines(page)).length, { message: "SET-UP: a red line after Save offer" }).toBeGreaterThan(0);
    return;
  }
  await setFold(page, "Value forecast", true);
  if (!await find(page, "box", "Cache seconds")) await flip(page, "Use the value forecast", true);
  await put(page, "Cache seconds", "9999"); await setFold(page, "Value forecast", false);
  await (await saveAtHead(page)).click();
  await expect.poll(async () => (await redLines(page)).some(line => /Cache seconds/.test(line)), { message: "SET-UP: the red line of Cache seconds" }).toBe(true);
}
// ---- end of the SET-UP

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let world: Promise<World> | undefined;
  const at = async (state: State) => { const w = await (world ??= start(width)); await toState(w, state); return w.page; };
  afterAll(async () => { if (world) expect(await (await world).close(), "requests that leave the shop").toEqual([]); }, LONG);

  for (const row of [1, 2] as const) it(`T282.1 row ${row} ${width} ${SOURCE}`, async () => {
    const red: string[] = [];
    for (const state of ["EMPTY", "LIST", "ALL"] as const) red.push(...split(state, width, await lookAt(await at(state), state, width), row));
    expect(red, red.join("\n")).toEqual([]);
  }, LONG);

  for (const state of ["EMPTY", "LIST", "ALL", "FOLD", "SWITCH"] as const) it(`T282 design ${SCREEN[state]} ${width} [builds/DESIGN.md]`, async () => {
    const page = await at(state), red: string[] = [], screen = SCREEN[state];
    // Every picture first, then the measures, then the planted faults.
    if (state === "FOLD" || state === "SWITCH") {
      const at = state === "FOLD" ? await box(page, "Cache seconds") : await find(page, "switch", "Any promo code"); if (at) await middle(at);
      red.push(...await shoot(page, screen)); await top(page); red.push(...await shoot(page, `${screen}-top`)); }
    const seen = await lookAt(page, state, width, true);
    if (state === "ALL") red.push(...await shootDown(page, screen)); else if (state !== "FOLD" && state !== "SWITCH") red.push(...await shoot(page, screen));
    red.push(...split(state, width, seen));
    red.push(...(await plantAll(page, state, width)).map(one => `${state} | PLANTED ${one}`));
    expect(red, red.join("\n")).toEqual([]);
  }, LONG);
});
