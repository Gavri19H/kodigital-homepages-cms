// S9 F6 new pop-up shape "side drawer": a value of popupShapes, picked on a pop-up rule or on the theme,
// drawn by the l7 pack as lg-dyn-popup--side_drawer. Unshaped rules and themes keep today's bytes.
// Interfaces: popups-model popupShapes / validatePopups, theme-popups popupsThemeGroup, the 5 editor
// shape lists, CR-S9-9 (four places helper).
import "../src/admin/leadgen/inspector/engine"; // the spec modules below need the engine loaded first
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POPUPS_TAB_SCRIPT } from "../src/admin/leadgen/dynamic/l7/popups-tab-script";
import { popupsThemeTab } from "../src/admin/leadgen/dynamic/l7/theme-tab";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import { bindings as exitOfferBindings } from "../src/admin/leadgen/inspector/spec/offer-parts/part-exit-offer";
import { spec as themeScreens } from "../src/admin/leadgen/inspector/spec/screens-theme";
import "../src/admin/leadgen/inspector/widgets/r6/p09";
import { P09_SECTION_WIDGET } from "../src/admin/leadgen/inspector/widgets/r6/p09-ids";
import { isPopupShape, popupShapes, projectPopups, validatePopups } from "../src/public/leadgen/dynamic/l7/popups-model";
import { popupsThemeGroup, popupThemeValues } from "../src/public/leadgen/dynamic/l7/theme-popups";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { maskCode } from "../scripts/dyn-look/corpus-hashes";
import { drawAtBase, drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";

const hasBrowser = existsSync(chromium.executablePath());
const PLACES = ["page", "canvas", "play", "preview"] as const;
const WIDTHS = [390, 1280] as const;
type Fixture = ReturnType<typeof lookFixture>;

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

const rule = { id: "help", popup: "lgs_help", trigger: { kind: "manual" }, where: [], once: false };
const parts = [
  { type: "QuestionHeadline", question_id: "headline", props: { text: "Pick one" } },
  { type: "ContinueButton", question_id: "open", props: { label: "More", dyn: { button_action: { do: "popup_open", popup: "lgs_help" } } } },
];
const helpPopup = { section_public_id: "lgs_help", display_mode: "popup" as const,
  components: [{ type: "TextBlock", question_id: "help_text", props: { text: "Help text" } }] };
const unset = lookFixture({ engine: "dyn", parts, sections: [helpPopup], quoteAreas: [{ area: "popups", settings: { rules: [rule] } }] });
const set = lookFixture({
  engine: "dyn", parts, sections: [helpPopup], theme: { dyn: { popups: { shape: "side_drawer" } } },
  quoteAreas: [{ area: "popups", settings: { rules: [{ ...rule, shape: "side_drawer" }] } }],
});

const theme = {
  id: "thm_drawer", name: "Drawer",
  roles: { brand_primary: "#193A57", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 18 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
type ValueMap = { option: string; stored: unknown }[];
const valueMapOf = (binding: unknown) => (binding as { valueMap?: ValueMap } | undefined)?.valueMap ?? [];

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-01-01T00:00:00Z")); });
afterEach(() => vi.useRealTimers());

describe("S9 F6 pop-up shape: side drawer", () => {
  it.skipIf(!hasBrowser)("unset → page bytes identical to base apart from hashed pack names (four places, 390 and 1280)", async () => {
    expect(await byteDrift(unset)).toEqual([]);
  }, 180_000);

  it.skipIf(!hasBrowser)("set → the side drawer shape reaches all four places", async () => {
    for (const width of WIDTHS) {
      const drawn = await drawFourPlaces(set, width);
      for (const place of PLACES) expect(drawn[place], `${place}@${width}`).toContain("side_drawer");
    }
  }, 180_000);

  it("the model accepts side_drawer on a rule and on the theme; unshaped rules project byte-identical", () => {
    expect(popupShapes).toContain("side_drawer");
    expect(isPopupShape("side_drawer")).toBe(true);
    const settings = { rules: [{ ...rule, shape: "side_drawer" }] };
    expect(validatePopups(settings)).toEqual([]);
    expect(projectPopups(settings).rules[0]!.shape).toBe("side_drawer");
    expect(validatePopups({ rules: [{ ...rule, shape: "drawer" }] }).length).toBeGreaterThan(0);

    expect(popupsThemeGroup.validate({ shape: "side_drawer" })).toEqual([]);
    expect(popupThemeValues({ shape: "side_drawer" }).shape).toBe("side_drawer");
    expect(popupsThemeGroup.cssVars({ shape: "side_drawer" })["--lg-dyn-popups-shape"]).toBe("side_drawer");
    expect(popupsThemeGroup.cssVars({})["--lg-dyn-popups-shape"]).toBe("card");
    expect(JSON.stringify(projectPopups({ rules: [rule] }))).toBe(
      '{"rules":[{"id":"help","popup":"lgs_help","trigger":{"kind":"manual"},"where":[],"once":false}]}');

    // The visitor pack draws the shape (host class lg-dyn-popup--<shape>, popup.ts).
    expect(LG_DYN_PACKS.l7!.js).toContain("lg-dyn-popup--side_drawer");
  });

  it("all five editor shape lists offer Side drawer", async () => {
    expect(POPUPS_TAB_SCRIPT).toContain("['side_drawer', 'Side drawer']");
    expect(await popupsThemeTab.render(theme as never)).toMatch(/<input type="radio" name="shape" value="side_drawer"[^>]*> Side drawer<\/label>/);
    const p09 = inspectorWidgets().find(widget => widget.id === P09_SECTION_WIDGET)!.source as { script: string };
    expect(p09.script).toContain("['Side drawer', 'side_drawer']");
    expect(valueMapOf(exitOfferBindings["part-exit-offer/style/shape"])).toContainEqual({ option: "Side drawer", stored: "side_drawer" });
    expect(valueMapOf(themeScreens.bindings["theme-popups/pop-up-frame/shape"])).toContainEqual({ option: "Side drawer", stored: "side_drawer" });
  });
});
