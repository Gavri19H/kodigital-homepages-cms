import { expect, it } from "vitest";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame, FRAME_BACK_POSITIONS, FRAME_IMAGE_ALIGNS } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { frameLookEdits, frameReadBack, readBack, writeFrameEdits } from "../src/public/leadgen/look/write-through";
import { funnelLooksOf, LOOK_SCOPE, themeLookSheet } from "../src/public/leadgen/look/css";
import { effectiveThemeDyn } from "../src/public/leadgen/designs/theme-dyn";
import { popupShapes } from "../src/public/leadgen/dynamic/l7/popups-model";
import { popupsThemeGroup } from "../src/public/leadgen/dynamic/l7/theme-popups";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/save";
import type { Looks } from "../src/public/leadgen/look/shape";

const design = getFunnelDesign(null);
const draw = (frame: object) => renderQuoteFrame({
  frame: effectiveFrame("centered", frame).frame, effectiveTokens: resolveTokens(design), sectionCount: 3,
  sectionsHtml: "Questions", bannersMountHtml: "", root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
});

function saveFrame(before: object, after: object, role: string, key: string, expected: unknown) {
  const edits = frameLookEdits(before, after, undefined);
  expect(edits.length).toBeGreaterThan(0);
  const saved = writeFrameEdits("f", {}, after, edits)!;
  const looks = funnelLooksOf(JSON.parse(JSON.stringify(saved.theme)));
  expect(looks).toEqual({ [role]: { [key]: expected } });
  expect(frameReadBack(saved.frame, looks)).toEqual(after);
  const shown = markupRecord(saved.frame, looks, MAP_ROWS.filter(r => r.binding.owner === "frame"));
  expect(themeLookSheet(LOOK_SCOPE, { funnel: looks }, design.breakpoints) + draw(shown)).toBe(draw(after));
  return saved;
}

it("104 restores every back position before composing the frame, even with hidden regions", () => {
  const drawings = new Set<string>();
  for (const enabled of [true, false]) for (const position of FRAME_BACK_POSITIONS) {
    const base = { header: { enabled }, footer: { enabled }, back: { style: "button", label: "Previous" } };
    const old = { ...base, back: { ...base.back, position } };
    const saved = saveFrame(base, old, "back_button", "place.region", position);
    expect(saved.frame).toEqual(base);
    drawings.add(draw(old));
  }
  expect(drawings.size).toBeGreaterThan(3);
});

it("108 saves image alignment at the edited index after insertion, removal or reorder", () => {
  const images = ["a", "b", "c"].map(id => ({ id, slot: "above_section", alt: id, url: "/media/" + id + ".webp" }));
  const drawings = new Set<string>();
  for (const list of [images, images.slice(1), images.toReversed(), [images[2]!, images[1]!]]) {
    const index = list.findIndex(image => image.id === "b");
    for (const align of FRAME_IMAGE_ALIGNS) {
      const old = { images: list.map((image, i) => i === index ? { ...image, align } : image) };
      const saved = saveFrame({ images: list }, old, "frame_image", "place.frame_align", { items: { [index]: align } });
      expect(saved.frame).toEqual({ images: list });
      if (list === images) drawings.add(draw(old));
    }
  }
  expect(drawings.size).toBe(FRAME_IMAGE_ALIGNS.length);
});

function themeEdit(id: string, value: string | number, current: object) {
  const plan = planLookSave({ scope: "theme", targetId: "test", current, rows: MAP_ROWS, control: { id, value } });
  return JSON.parse(JSON.stringify(lookSaveRequests(plan)[0]!.body)) as { dyn: Record<string, Record<string, unknown>>; looks: Looks };
}

it("102 saves all six popup forms and supplies the same variables to the popup player", () => {
  const id = "theme-popups/pop-up-frame/shape";
  const rows = MAP_ROWS.filter(r => r.control === id);
  const drawings = new Set<string>();
  for (const shape of popupShapes) {
    const old = { dyn: { popups: { shape, backdrop: 40 } } };
    const { dyn, looks } = themeEdit(id, shape, old);
    expect(looks).toEqual({ popup: { "place.variant": shape } });
    expect(dyn).toEqual({ popups: { backdrop: 40 } });
    expect(readBack({ dyn }, rows, looks, "theme")).toEqual(old);
    const css = (input: object) => JSON.stringify(popupsThemeGroup.cssVars(input));
    const expected = css(old.dyn.popups);
    for (const shown of [effectiveThemeDyn({ dyn, looks }), effectiveThemeDyn(null, dyn, looks)]) {
      expect(css(shown!.popups!)).toBe(expected);
    }
    drawings.add(expected);
  }
  expect(drawings.size).toBe(popupShapes.length);
});

it("105 changes only the close control, keeping the popup form and dismissal policy", () => {
  const id = "theme-popups/pop-up-frame/close-button";
  for (const close_button of ["none", "top_right"]) for (const tap_outside_closes of [false, true]) {
    const old = { dyn: { popups: { shape: "sheet", close_button, tap_outside_closes } } };
    const { dyn, looks } = themeEdit(id, close_button, old);
    expect(looks).toEqual({ popup: { "place.close_button": close_button } });
    expect(dyn.popups).not.toHaveProperty("close_button");
    expect(readBack({ dyn }, MAP_ROWS.filter(r => r.control === id), looks, "theme")).toEqual(old);
    const css = (o: object) => JSON.stringify(popupsThemeGroup.cssVars(o));
    for (const shown of [effectiveThemeDyn({ dyn, looks }), effectiveThemeDyn(null, dyn, looks)]) {
      expect(css(shown!.popups!)).toBe(css(old.dyn.popups));
      expect(popupsThemeGroup.cssVars(shown!.popups!)["--lg-dyn-popups-close-button"]).toBe(close_button);
    }
  }
});
