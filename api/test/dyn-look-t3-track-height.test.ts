import { parse } from "postcss";
import { expect, it } from "vitest";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame, type FrameProgressConfig } from "../src/public/leadgen/designs/frames";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { withDynProgressPreview } from "../src/public/leadgen/dynamic/l6/progress-preview";
import { LOOK_SCOPE, themeLookSheet, type LookValues } from "../src/public/leadgen/look";
import { visiblePage } from "./helpers/leadgen-visible-paint";

const row = '.lg-frame-region.lg-frame-progress[data-frame-region="progress"]';
const scope = `${LOOK_SCOPE} :where(${row})`;
const chartTrack = "#456789";
const tokens = resolveTokens(defaultFunnelDesign);
const bp = tokens.design.breakpoints;
const chrome = funnelChromeCss(tokens.design, "#lg-funnel-root", { frameRegions: true }).split("\n@media")[0]!;
const sheet = (values: LookValues) => themeLookSheet(LOOK_SCOPE, { saved: { progress_track: values } }, bp);

// Compare the old thickness classes and the look on the same rendered frame. The paint helper reads one
// rule per line and simple compounds, so expand the page branch of :is and the single row in :where.
function drawing(style: string, css: string, thickness: FrameProgressConfig["thickness"] = "m") {
  const { frame } = effectiveFrame("centered", { progress: { style, thickness, icon: "star" } });
  const html = withDynProgressPreview(renderQuoteFrame({
    frame, effectiveTokens: { ...tokens, progressTrack: chartTrack }, sectionsHtml: "", bannersMountHtml: "",
    sectionCount: 2, root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  }), undefined, ["a", "b"], "a", { track: chartTrack });
  const frameCss = Array.from(html.matchAll(/<style>(.*?)<\/style>/gs), m => m[1]).join("\n");
  const look = css.replaceAll(LOOK_SCOPE, "#lg-funnel-root").replaceAll(`:where(${row})`, row).replaceAll("}", "}\n");
  const { visible } = visiblePage(`${chrome}\n${frameCss}\n${look}`, html);
  const track = visible.find(e => e.classes.includes("lg-progress-track") || e.el.attrs.has("data-lg-progress-track"))!;
  const fill = visible.find(e => e.classes.includes("lg-progress-fill"));
  return {
    height: track.style.get("height")?.value,
    colour: track.style.get("background-color")?.value,
    corners: track.style.get("border-radius")?.value,
    marker: fill?.pseudos.get("::after")?.get("height")?.value,
    glyph: fill?.pseudos.get("::before")?.get("width")?.value,
    padding: visible.find(e => e.classes.includes("lg-progress"))?.style.get("padding")?.value,
  };
}

it("matches the classic thicknesses, including the icon disc, glyph and space reserved at both ends", () => {
  for (const style of ["bar", "percent", "icon_on_track"]) {
    for (const [size, height] of [["s", "4px"], ["m", tokens.design.progress.height], ["l", "12px"]] as const) {
      const old = drawing(style, "", size);
      expect(old.height).toBe(height);
      if (style === "icon_on_track") {
        expect(old.marker).toContain(height);
        expect(old.glyph).toContain(old.marker!);
        expect(old.padding).toContain(old.marker!);
      }
      expect(drawing(style, sheet({ "size.height": height })), `${style} ${size}`).toEqual(old);
    }
  }
  expect(sheet({})).toBe("");
  expect(sheet({ "size.height": "auto" })).toBe(`${scope} .lg-progress-track{height:auto!important}`);
});

const dynamicHeights = (css: string) => ["dyn_sections", "dyn_counter"].map(style => drawing(style, css).height);

it("keeps the named steps and counter at their own heights", () => {
  expect(dynamicHeights("")).toEqual(["5px", "6px"]);
  expect(dynamicHeights(sheet({ "size.height": "12px" }))).toEqual(["5px", "6px"]);
});

it("keeps the chart track colour until a fill is stored, and draws fill and corners on both track selectors", () => {
  const height = { "size.height": "4px" };
  const mixed = sheet({ ...height, "box.fill.colour": "#2468AC", "box.corners.all": 3 });
  for (const style of ["bar", "dyn_sections", "dyn_counter"]) {
    expect(drawing(style, sheet(height)).colour, style).toBe(chartTrack);
    expect(drawing(style, mixed), style).toMatchObject({
      colour: "#2468AC", corners: "3px", height: style === "bar" ? "4px" : style === "dyn_sections" ? "5px" : "6px",
    });
  }
});

it("detects a planted height selector reaching the wrong track, including in responsive rules", () => {
  const css = sheet({ "size.height": "4px", "size.height@desktop": "12px", "size.height@phone": "7px" });
  const targets = (text: string) => {
    const rows: string[] = [];
    parse(text).walkDecls("height", d => {
      const rule = d.parent;
      if (rule?.type === "rule") rows.push(`${rule.selector} ${d.value}`);
    });
    return rows;
  };
  const classic = `${scope} .lg-progress-track`;
  const wrong = `${scope} [data-lg-progress-track]`;
  const expected = ["4px", "12px", "7px"].map(height => `${classic} ${height}`);
  expect(targets(css)).toEqual(expected);
  const planted = css.replace(`${classic}{height:7px`, `${classic},${wrong}{height:7px`);
  expect(targets(planted).filter(target => !expected.includes(target))).toEqual([`${classic},${wrong} 7px`]);

  // Apply the phone rules to the rendered tracks to verify the effect of the extra selector.
  let phone = "";
  parse(planted).walkAtRules("container", block => {
    if (block.nodes && block.params === `lg-page (max-width: ${bp.mobileMax})`) phone += block.nodes.join("");
  });
  expect(dynamicHeights(phone)).toEqual(["7px", "7px"]);
});
