import { expect, it } from "vitest";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { withDynProgressPreview } from "../src/public/leadgen/dynamic/l6/progress-preview";
import { funnelLooksOf, LOOK_SCOPE, themeLookSheet } from "../src/public/leadgen/look/css";
import { rowsFor } from "../src/public/leadgen/look/map/index";
import {
  frameLookEdits, frameWithoutEchoes, partLookEdits, partWithoutEchoes, writeFrameEdits, writePartEdits,
} from "../src/public/leadgen/look/write-through";
import { parseHtml } from "./helpers/mini-dom";

ensureDynamicRegistered();
const effectiveTokens = resolveTokens(getFunnelDesign());
const { design } = effectiveTokens;

it.each([
  { style: "dyn_counter", from: "Thin", height: "6px" },
  { style: "dyn_sections", from: "Thin", height: "5px" },
  { style: "bar", from: "Thin", height: design.progress.height },
  { style: "dyn_counter", from: "unset", height: "6px" },
])("$style from $from to Medium stores the choice and no look, and draws the unmodified default", ({ style, from, height }) => {
  const original = { theme: {}, frame: { progress: { style } } };
  const thin = { progress: { style, thickness: "s" } };
  const stored = from === "Thin" ? writeFrameEdits("f", {}, thin, frameLookEdits(original.frame, thin, undefined))! : original;
  if (from === "Thin") {
    expect(stored).toStrictEqual({ theme: { looks: { progress_track: { "size.height": "4px" } } }, frame: original.frame });
  }

  const medium = { progress: { style, thickness: "m" } };
  const looks = funnelLooksOf(stored.theme);
  const edits = frameLookEdits(stored.frame, medium, looks);
  const kept = frameWithoutEchoes(stored.frame, medium, looks);
  const saved = writeFrameEdits("f", stored.theme, kept, edits) ?? { theme: stored.theme, frame: kept };
  expect(saved).toStrictEqual({ theme: {}, frame: medium });

  const [today, drawn] = [original, saved].map(({ theme, frame }) => {
    const css = themeLookSheet(LOOK_SCOPE, { funnel: funnelLooksOf(theme) }, design.breakpoints);
    const page = renderQuoteFrame({
      frame: effectiveFrame("centered", frame).frame, effectiveTokens, sectionCount: 2, sectionsHtml: "", bannersMountHtml: "",
      root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
    });
    return css + withDynProgressPreview(page, undefined, ["a", "b"], "a");
  });
  expect(drawn).toBe(today);
  const region = parseHtml(drawn!).querySelector('[data-frame-region="progress"]')!;
  expect(region.classList.contains("lg-frame-progress--th-m")).toBe(true);
  if (style === "bar") {
    expect(region.querySelector(".lg-progress-track")).toBeTruthy();
    expect(funnelChromeCss(design, LOOK_SCOPE, { frameRegions: true }))
      .toContain(`.lg-frame-progress--th-m .lg-progress-track{height:${height}}`);
  } else {
    expect(region.querySelector("[data-lg-progress-track]")!.getAttribute("style")).toContain(`height:${height};`);
  }
});

it("at funnel scope, Medium after Thin clears the look like a null reset and keeps the choice in the frame", () => {
  const row = rowsFor("theme-progress").find(r => r.control === "theme-progress/look/thickness")!;
  const selector = { path: row.binding.path };
  const frame = { progress: { style: "bar" } };
  const thin = writeFrameEdits("f", {}, { progress: { ...frame.progress, thickness: "s" } },
    [{ row, selector, value: "s" }])!;
  expect(thin).toStrictEqual({ theme: { looks: { progress_track: { "size.height": "4px" } } }, frame });

  const medium = writeFrameEdits("f", thin.theme, thin.frame, [{ row, selector, value: "m" }]);
  const reset = writeFrameEdits("f", thin.theme, thin.frame, [{ row, selector, value: null }]);
  expect(reset).toStrictEqual({ theme: {}, frame });
  expect(medium).toStrictEqual({ theme: {}, frame: { progress: { ...frame.progress, thickness: "m" } } });
});

it("Follow theme clears the headline weight written by Bold", () => {
  const node = { type: "QuestionHeadline", question_id: "q", props: { dyn: {} } };
  const original = { components: [node] };
  const bold = { components: [{ ...node, props: { dyn: { text_look: { weight: "bold" } } } }] };
  const saved = writePartEdits(bold, partLookEdits(original, bold, undefined, true));
  const look = { headline: { "text.weight": 700 } };
  expect(saved).toStrictEqual({ components: [{ ...node, look }] });
  const follow = { components: [{ ...node, look, props: { dyn: { text_look: { weight: "theme" } } } }] };
  const edits = partLookEdits(saved, follow, undefined, true);
  expect(writePartEdits(partWithoutEchoes(saved, follow), edits)).toStrictEqual(original);
});
