import { describe, expect, it } from "vitest";
import { visible, WAIT } from "./helpers/dyn-t242-offer";
import type { Width } from "./helpers/dyn-t254";
import { Spot, TYPED, type Place } from "./helpers/dyn-t259";

// T259, the pictures without leaving. offer-new, offer-split and offer-keys at 1280 are taken after STAY by row 1 of dyn-t259-1-leave.
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
const toEnd = (s: Spot) => s.page.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)");
async function shot(screen: string, place: Place, width: Width, ready: (s: Spot) => Promise<unknown> = async () => {}) {
  const spot = new Spot(place, width);
  try {
    await spot.open();
    await spot.type();
    await ready(spot);
    expect(await spot.holds(), "SET-UP " + screen).toMatchObject(TYPED[place]);
    await spot.shoot(screen);
    expect(spot.asked, screen + ": nobody left, nothing asks").toEqual([]);
  } finally { await spot.close(); }
}
describe("T259 pictures", () => {
  for (const [screen, place] of [["offer-new", "NEW"], ["offer-split", "SPLIT"], ["offer-keys", "KEY"]] as const)
    it(`picture ${screen} at 390`, () => shot(screen, place, 390), WAIT * 2);
  for (const width of [390, 1280] as const) {
    it(`picture state-new-full at ${width}`, () => shot("state-new-full", "NEW", width, s => s.product()), WAIT * 2);
    it(`picture state-rule at ${width}`, () => shot("state-rule", "RULE", width, async s => {
      const away = visible(s.page.locator("#l8-r-cond-mount button")).filter({ hasText: /^\s*×\s*$/ });
      expect(await away.count(), "SET-UP: the condition's ×").toBeGreaterThan(0);
      await s.box().scrollIntoViewIfNeeded();
    }), WAIT * 2);
    it(`picture state-split-full at ${width}`, async () => {
      const spot = new Spot("SPLIT", width);
      try {
        await spot.open();
        await spot.type();
        const share = await spot.holds();
        await spot.rules();
        const mount = spot.page.locator("#l8-r-cond-mount");
        await visible(mount.getByText("+ Add condition", { exact: true })).first().click();
        await visible(mount.getByLabel("Value", { exact: true })).first().fill("US");
        await toEnd(spot);
        expect(share).toEqual(TYPED.SPLIT);
        await spot.shoot("state-split-full");
      } finally { await spot.close(); }
    }, WAIT * 2);
  }
});
