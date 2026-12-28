import { afterAll, describe, expect, it } from "vitest";
import { settle, typeIn } from "./helpers/dyn-t244-offer";
import { box, fresh, middle, openWorld, save, type World } from "./helpers/dyn-t258-new-offer";
import { addList, any } from "./helpers/dyn-t282-more-offer";
import { redLines } from "./helpers/dyn-t282-refused-offer";
import { FOLDS, lookAt, plantAll, SCREEN, shoot, shootDown, split, top, type State } from "./helpers/dyn-t282d";

// T282 rows 1 and 2, the pictures and the design rules of New product offer. Expected values are the page's, never the build's.
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
const LONG = 150_000, SOURCE = "[S0:NEW-OFFER-LAYOUT]";

// ---- SET-UP: to be replaced by the rows' common helper (helpers/dyn-t282.ts) as soon as it stands; nothing below this block changes then.
const fold = (w: World, name: string) => w.page.locator("summary:visible").filter({ hasText: new RegExp(`^\\s*${name}(?!\\p{L})`, "u") });
async function toState(w: World, state: State) {
  const { page } = w;
  if (state === "EMPTY") { await page.goto(page.url().replace(/\/offers.*/, "/offers/new")); await save(page).waitFor(); await settle(page); return; }
  await fresh(w);
  if (state === "FOLD") {
    const at = any(page, "Cache seconds");
    await fold(w, "Value forecast").click();
    if (!await at.isVisible()) await any(page, "Use the value forecast").click();
    await typeIn(page, at, "9999"); await fold(w, "Value forecast").click(); await at.waitFor({ state: "hidden" });
    await save(page).click(); await at.waitFor();
    await expect.poll(async () => (await redLines(page)).some(line => /Cache seconds/.test(line)), { message: "SET-UP: the red line of Cache seconds" }).toBe(true);
    return;
  }
  await addList(page);
  const mores = page.locator("details:not([open]) > summary:visible").filter({ hasText: /^\s*More\b/ });
  if (state === "LIST") await mores.last().click();
  else {
    for (const name of FOLDS) if (!/labels$/.test(name)) await fold(w, name).click();
    const adds = page.locator("button:visible").filter({ hasText: /^\s*\+?\s*Add\b/ }), names = [...new Set((await adds.allInnerTexts()).map(t => t.trim()))];
    for (const name of names) await adds.filter({ hasText: name }).first().click();
    for (let n = await mores.count(); n > 0; n--) await mores.first().click();
  }
  await settle(page);
}
// ---- end of the SET-UP

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  let shop: Promise<World> | undefined;
  const at = async (state: State) => { const w = await (shop ??= openWorld(width)); await toState(w, state); return w.page; };
  afterAll(async () => { if (shop) expect(await (await shop).close(), "requests that leave the shop").toEqual([]); }, LONG);

  for (const row of [1, 2] as const) it(`T282.1 row ${row} ${width} ${SOURCE}`, async () => {
    const red: string[] = [];
    for (const state of ["EMPTY", "LIST", "ALL"] as const) red.push(...split(state, width, await lookAt(await at(state), state, width), row));
    expect(red, red.join("\n")).toEqual([]);
  }, LONG);

  for (const state of ["EMPTY", "LIST", "ALL", "FOLD"] as const) it(`T282 design ${SCREEN[state]} ${width} [builds/DESIGN.md]`, async () => {
    const page = await at(state), red: string[] = [], screen = SCREEN[state];
    // Every picture first, then the measures, then the planted faults.
    if (state === "FOLD") { await middle(box(page, "Cache seconds")); red.push(...await shoot(page, screen)); await top(page); red.push(...await shoot(page, `${screen}-top`)); }
    const seen = await lookAt(page, state, width, true);
    if (state === "ALL") red.push(...await shootDown(page, screen)); else if (state !== "FOLD") red.push(...await shoot(page, screen));
    red.push(...split(state, width, seen));
    red.push(...(await plantAll(page, state, width)).map(one => `${state} | PLANTED ${one}`));
    expect(red, red.join("\n")).toEqual([]);
  }, LONG);
});
