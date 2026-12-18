// S9 F6 header row: a designless section (display_mode "header", quote area "header") whose parts sit in the
// frame header's left / centre / right slots. Newer engine only. Unset (no header area) = today's bytes.
// Interfaces: draw-api.md §10 CR-S9-4 (renderQuoteFrame headerSlots), CR-S9-5 (display_mode "header"),
// CR-S9-9 (four places helper); S9 header-area model/render.
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import type { DynIssue } from "../src/public/leadgen/dynamic/registry";
import { headerDisplayModeIssues, projectHeaderArea, validateHeaderArea } from "../src/public/leadgen/dynamic/header-area/model";
import { renderHeaderSlots } from "../src/public/leadgen/dynamic/header-area/render";
import { maskCode } from "../scripts/dyn-look/corpus-hashes";
import { drawAtBase, drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";
import { parseHtml } from "./helpers/mini-dom";

const hasBrowser = existsSync(chromium.executablePath());
const PLACES = ["page", "canvas", "play", "preview"] as const;
const WIDTHS = [390, 1280] as const;
const SLOTS = ["left", "centre", "right"] as const;
type Fixture = ReturnType<typeof lookFixture>;
type Draw = typeof drawFourPlaces;

// Hashed pack file names (name.<8 hex>.js|css) differ between builds; nothing else may.
// I1 normalisation on today's side; drawAtBase already returns it normalised.
// ponytail: strips the progress-row markers S2 added after BASE under ruling X34 (data only, no visual change);
// CR-S9-12 asks S2's helper to own this "approved since BASE" list for every session.
const X34 = (s: string) => s.replace(/ data-lg-(?:progress-(?:label|track|fill)|step-on)(?:="")?(?=[\s>])/g, "");
const normal = (html: string) => X34(maskCode(html).text);
async function byteDrift(fixture: Fixture, draw: Draw = drawFourPlaces): Promise<string[]> {
  const drift: string[] = [];
  for (const width of WIDTHS) {
    const now = await draw(fixture, width);
    for (const place of PLACES) {
      if (normal(now[place]) !== X34(await drawAtBase(fixture, place, width))) drift.push(`${place}@${width}`);
    }
  }
  return drift;
}

// Generic parts: a logo picture, a button that opens a pop-up, a progress row.
const logo = { type: "ImageBlock", question_id: "logo", props: { source: "auto_logo" } };
const helpButton = { type: "ContinueButton", question_id: "help",
  props: { label: "Help", dyn: { button_action: { do: "popup_open", popup: "lgs_help" } } } };
const progressRow = { type: "ProgressBar", question_id: "progress", props: { mode: "step", step: 1, totalSteps: 3, label: "Progress" } };
const screenParts = [
  { type: "QuestionHeadline", question_id: "headline", props: { text: "Pick one" } },
  { type: "ContinueButton", question_id: "next", props: { label: "Continue" } },
];
const helpPopup = { section_public_id: "lgs_help", display_mode: "popup" as const,
  components: [{ type: "TextBlock", question_id: "help_text", props: { text: "Help text" } }] };
const headerSection = { section_public_id: "lgs_head", display_mode: "header" as const, components: [logo, helpButton, progressRow] };
const popupRules = { rules: [{ id: "help", popup: "lgs_help", trigger: { kind: "manual" }, where: [], once: false }] };
const headerArea = { section: "lgs_head", slots: ["left", "right", "centre"] };

const unset = lookFixture({ engine: "dyn", parts: screenParts, sections: [helpPopup], quoteAreas: [{ area: "popups", settings: popupRules }] });
const set = lookFixture({
  engine: "dyn", parts: screenParts, sections: [headerSection, helpPopup],
  quoteAreas: [{ area: "popups", settings: popupRules }, { area: "header", settings: headerArea }],
});

function frameInput(frame = effectiveFrame("centered").frame) {
  return {
    root: { quoteId: "q", funnelId: "f", funnelVariantId: "v", contentVersion: 1 }, frame,
    effectiveTokens: resolveTokens(getFunnelDesign()), sectionCount: 1, bannersMountHtml: LG_BANNERS_MOUNT_HTML,
    sectionsHtml: '<section data-lg-section data-lg-section-id="one"></section>',
  };
}

function findComponent(value: unknown, id: string): Record<string, unknown> | undefined {
  if (Array.isArray(value)) {
    for (const entry of value) { const hit = findComponent(entry, id); if (hit) return hit; }
  } else if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (record.question_id === id && typeof record.type === "string") return record;
    for (const entry of Object.values(record)) { const hit = findComponent(entry, id); if (hit) return hit; }
  }
  return undefined;
}

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-01-01T00:00:00Z")); });
afterEach(() => vi.useRealTimers());

describe("S9 F6 header row with left / centre / right slots", () => {
  it.skipIf(!hasBrowser)("unset → page bytes identical to base apart from hashed pack names (four places, 390 and 1280)", async () => {
    expect(await byteDrift(unset)).toEqual([]);
  }, 180_000);

  it.skipIf(!hasBrowser)("set → the header slots and their parts are drawn in all four places", async () => {
    const want = { left: "ImageBlock", centre: "ProgressBar", right: "ContinueButton" } as const;
    for (const width of WIDTHS) {
      const drawn = await drawFourPlaces(set, width);
      for (const place of PLACES) {
        const doc = parseHtml(drawn[place]);
        for (const slot of SLOTS) {
          const box = doc.querySelector(`.lg-frame-header [data-lg-header-slot="${slot}"]`);
          expect(box, `${place}@${width} ${slot}`).not.toBeNull();
          expect(box!.className.split(/\s+/)).toContain("lg-frame-header-slot");
          expect(box!.querySelector(`[data-component-type="${want[slot]}"]`), `${place}@${width} ${slot}`).not.toBeNull();
        }
      }
    }
  }, 180_000);

  it("validates slots: only left / centre / right, and more slots than parts is refused", () => {
    expect(validateHeaderArea({ section: "lgs_head", slots: ["left", "centre", "right", "left"] })).toEqual([]);
    for (const bad of [
      { section: "lgs_head", slots: ["middle"] }, { section: "lgs_head", slots: ["Left"] },
      { section: "lgs_head", slots: ["left", 2] }, { section: "lgs_head", slots: "left" }, { slots: ["left"] }, null,
    ]) {
      const issues = validateHeaderArea(bad);
      expect(issues.length, JSON.stringify(bad)).toBeGreaterThan(0);
      for (const issue of issues) expect(issue.message.length).toBeGreaterThan(0);
    }
    expect(projectHeaderArea({ section: "lgs_head", slots: ["right", "left"] })).toEqual({ section: "lgs_head", slots: ["right", "left"] });
    // A slot list longer than the section's parts is refused: nothing is drawn in the header.
    expect(renderHeaderSlots(['<i data-x="one"></i>'], ["left", "right"])).toEqual({});
  });

  it("takes any normal part into its chosen slot; without slots the frame is byte-identical", () => {
    const html = { logo: '<img data-x="logo" alt="">', button: '<button data-x="button">Help</button>', progress: '<div data-x="progress"></div>' };
    const parts = [html.logo, html.button, html.progress];
    const spread = renderHeaderSlots(parts, ["left", "right", "centre"]);
    expect(Object.keys(spread).sort()).toEqual(["centre", "left", "right"]);
    expect(spread.left).toContain('data-x="logo"');
    expect(spread.centre).toContain('data-x="progress"');
    expect(spread.right).toContain('data-x="button"');
    // Two parts in one slot keep part order; an empty slot is absent.
    const shared = renderHeaderSlots(parts, ["left", "left", "right"]);
    expect(Object.keys(shared).sort()).toEqual(["left", "right"]);
    expect(shared.left!.indexOf('data-x="logo"')).toBeLessThan(shared.left!.indexOf('data-x="button"'));

    const input = frameInput();
    expect(renderQuoteFrame({ ...input, headerSlots: undefined })).toBe(renderQuoteFrame(input));
    const doc = parseHtml(renderQuoteFrame({ ...input, headerSlots: spread }));
    for (const [slot, marker] of [["left", "logo"], ["centre", "progress"], ["right", "button"]] as const) {
      const box = doc.querySelector(`.lg-frame-header [data-lg-header-slot="${slot}"]`);
      expect(box, slot).not.toBeNull();
      expect(box!.className.split(/\s+/)).toContain("lg-frame-header-slot");
      expect(box!.querySelector(`[data-x="${marker}"]`), slot).not.toBeNull();
    }
  });

  it("is never offered or saved on an older-engine funnel (planted: a validator that accepts it is caught)", () => {
    type Guard = (engine: "dyn" | "classic") => DynIssue[];
    const leaks = (guard: Guard): string[] => [
      ...(guard("classic").length === 0 ? ["older engine accepts display_mode header"] : []),
      ...(guard("dyn").length > 0 ? ["newer engine refuses display_mode header"] : []),
    ];
    expect(leaks(headerDisplayModeIssues)).toEqual([]);
    for (const issue of headerDisplayModeIssues("classic")) expect(issue.message.length).toBeGreaterThan(0);
    const planted: Guard = () => [];
    expect(leaks(planted)).toEqual(["older engine accepts display_mode header"]);
  });

  it.skipIf(!hasBrowser)("a button in the header keeps its open-pop-up action and the header stays sticky", async () => {
    for (const width of WIDTHS) {
      const { page } = await drawFourPlaces(set, width);
      expect(parseHtml(page).querySelector('[data-lg-header-slot="right"] [data-component-type="ContinueButton"]')).not.toBeNull();
      const json = page.match(/id="lg-config"[^>]*>([\s\S]*?)<\/script>/)?.[1];
      expect(json, `lg-config @${width}`).toBeDefined();
      const button = findComponent(JSON.parse(json!), "help");
      const action = (button?.dyn as Record<string, unknown> | undefined)?.button_action
        ?? ((button?.props as Record<string, unknown> | undefined)?.dyn as Record<string, unknown> | undefined)?.button_action;
      expect(action).toEqual({ do: "popup_open", popup: "lgs_help" });
    }
    const sticky = effectiveFrame("centered", { header: { sticky: true } } as never).frame;
    const doc = parseHtml(renderQuoteFrame({ ...frameInput(sticky), headerSlots: { right: '<button data-x="button">Help</button>' } }));
    expect(doc.querySelector('.lg-frame-header--sticky [data-lg-header-slot="right"] [data-x="button"]')).not.toBeNull();
  }, 180_000);
});
