// S9 B2 pinned-button fade: the fade above a pinned button uses the pinned bar look's overlay fill
// (pinned_bar box.overlay.colour) when one is stored; unset = today's white, live pages keep their bytes.
// Interfaces: draw-api.md §2 (theme looks), §4 LookValues, CR-S9-8 role extra (pinFadeExtra), CR-S9-9.
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pinFadeExtra } from "../src/public/leadgen/dynamic/looks-css/pin-fade";
import type { LookValues } from "../src/public/leadgen/look/index";
import { maskCode } from "../scripts/dyn-look/corpus-hashes";
import { drawAtBase, drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";

const hasBrowser = existsSync(chromium.executablePath());
const PLACES = ["page", "canvas", "play", "preview"] as const;
const WIDTHS = [390, 1280] as const;
// CR-S9-8 frozen: the hook gets the pinned bar role's full written selectors (draw-api §10).
const SELECTORS = [":is(#lg-funnel-root,.lg-preview) [data-lg-pin=\"bottom\"]"];
const WHITE_FADE = "linear-gradient(transparent,#fff 32px)";
const COLOUR = "#112233";
type Fixture = ReturnType<typeof lookFixture>;
type Extra = typeof pinFadeExtra;

// I1 normalisation on today's side; drawAtBase already returns it normalised.
// ponytail: strips the progress-row markers S2 added after BASE under ruling X34 (data only, no visual change);
// CR-S9-12 asks S2's helper to own this "approved since BASE" list for every session.
const X34 = (s: string) => s.replace(/ data-lg-(?:progress-(?:label|track|fill)|step-on)(?:="")?(?=[\s>])/g, "");
const normal = (html: string) => X34(maskCode(html).text);
async function byteDrift(fixture: Fixture): Promise<string[]> {
  const drift: string[] = [];
  for (const width of WIDTHS) {
    const now = await drawFourPlaces(fixture, width);
    for (const place of PLACES) {
      if (normal(now[place]) !== X34(await drawAtBase(fixture, place, width))) drift.push(`${place}@${width}`);
    }
  }
  return drift;
}

// A pinned bottom button with the fade on (button_look.fade → data-lg-pin-fade).
const parts = [
  { type: "QuestionHeadline", question_id: "headline", props: { text: "Pick one" } },
  { type: "ContinueButton", question_id: "next", props: { label: "Continue", dyn: { stick: { to: "bottom" }, button_look: { fade: true } } } },
];
const unset = lookFixture({ engine: "dyn", parts });
const set = lookFixture({ engine: "dyn", parts, theme: { looks: { pinned_bar: { "box.overlay.colour": COLOUR } } } });

// pinned_bar values without an overlay colour: the extra must write nothing for any of them.
const UNSET: LookValues[] = [{}, { "box.fill.colour": "#445566" }, { "text.size": 18 }];
const unsetEmits = (extra: Extra) => UNSET.filter(values => extra.css(values, SELECTORS) !== "").map(values => JSON.stringify(values));
const colouredFade = new RegExp(`::before\\s*\\{[^}]*${COLOUR}`, "i");

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-01-01T00:00:00Z")); });
afterEach(() => vi.useRealTimers());

describe("S9 B2 pinned-button fade follows the pinned bar overlay fill", () => {
  it.skipIf(!hasBrowser)("unset → the fade stays white and page bytes are identical to base (four places, 390 and 1280)", async () => {
    expect(await byteDrift(unset)).toEqual([]);
    for (const width of WIDTHS) {
      const drawn = await drawFourPlaces(unset, width);
      for (const place of PLACES) {
        expect(drawn[place], `${place}@${width}`).toContain(WHITE_FADE);
        expect(drawn[place], `${place}@${width}`).not.toContain(COLOUR);
      }
    }
  }, 180_000);

  it.skipIf(!hasBrowser)("set → the fade above the pinned button uses the overlay fill in all four places", async () => {
    const css = pinFadeExtra.css({ "box.overlay.colour": COLOUR }, SELECTORS);
    expect(css).toMatch(colouredFade);
    expect(css).toContain("data-lg-pin-fade");
    for (const width of WIDTHS) {
      const drawn = await drawFourPlaces(set, width);
      for (const place of PLACES) expect(drawn[place], `${place}@${width}`).toMatch(colouredFade);
    }
  }, 180_000);

  it("planted: a pin-fade extra that writes CSS for unset values is caught", () => {
    expect(pinFadeExtra.role).toBe("pinned_bar");
    expect(unsetEmits(pinFadeExtra)).toEqual([]);
    const planted: Extra = { role: "pinned_bar", css: (values, selectors) => pinFadeExtra.css({ "box.overlay.colour": "#ffffff", ...values }, selectors) };
    expect(unsetEmits(planted)).toEqual(UNSET.map(values => JSON.stringify(values)));
  });
});
