// R5-I: (1) "Hide on these screens" really hides the progress row on dynamic pages;
// (2) Frame > Colour shows only on desktop (phones stay full-bleed);
// (3) with a desktop width saved, the desktop progress strip follows the frame column.
// Shapes are the walk funnel's stored ones (quote 16 / funnel 41, theme "Walk").
import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame, type EffectiveFrameConfig } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { progressArea, type ProgressSettings } from "../src/public/leadgen/dynamic/l6/progress-area";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { computedStyle, parseDom, rulesFor } from "./helpers/leadgen-visible-paint";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { dynFrameCss } from "../src/public/leadgen/designs/dyn-frame";

// Walk 01..10 screen ids (stand-ins); hide_on = Walk 01, 02, 03, 06, 09 as saved on the live quote.
const ids = Array.from({ length: 10 }, (_, i) => `walk${String(i + 1).padStart(2, "0")}`);
const hideOn = ["walk01", "walk02", "walk03", "walk06", "walk09"];
const progress: ProgressSettings = { sections: {
  segments: [
    { label: "About You", screens: ids.slice(0, 4) },
    { label: "Your Body", screens: ids.slice(4, 7) },
    { label: "Your Plan", screens: ids.slice(7) },
  ],
  hide_on: hideOn, hide_unmapped: false,
} };

function walkFrame(): EffectiveFrameConfig {
  return effectiveFrame("centered", {
    progress: { style: "dyn_sections", position: "under_header", width: "content", sticky: true },
    back: { style: "round_icon", position: "beside_progress" },
    background: { role: "surface_wash", style: "flat", image_media_id: null },
    section_slot: { max_width_px: 430 },
  } as never).frame;
}

// One rule per line, so the visible-paint cascade can read the page's real <style> blocks.
function oneRulePerLine(css: string): string {
  return css.replace(/}/g, "}\n");
}

function visitorOn(current: string, backShown: boolean) {
  ensureDynamicRegistered();
  const sections = ids.map(id => ({ section_public_id: id, components: [] }));
  const frame = renderQuoteFrame({
    frame: walkFrame(), effectiveTokens: resolveTokens(getFunnelDesign()), sectionCount: ids.length,
    sectionsHtml: "", bannersMountHtml: "", root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  });
  const doc = miniDocument(`<html><head></head><body>${frame}</body></html>`);
  doc.readyState = "loading";
  // Back visibility is engine-owned (frame.ts): stand in for the engine's choice on this screen.
  for (const back of doc.querySelectorAll(".lg-back")) back.hidden = !backShown;
  const context = createContext({
    window: new EventTarget(), document: doc, HTMLElement: MiniNode, CustomEvent,
    getComputedStyle: (node: MiniNode) => ({ getPropertyValue: (key: string) => node.style[key] ?? "" }),
    matchMedia: () => ({ matches: false }),
    console: { warn(_lane: string, _hook: string, error: unknown) { throw error; } },
  });
  const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", context) as {
    c(hook: "boot" | "screenEnter", ...args: unknown[]): void;
  };
  for (const pack of progressArea.packs) runInContext(LG_DYN_PACKS[pack]!.js, context);
  runtime.c("boot", {
    config: { sections, dyn: { quote: { progress } } },
    answers: () => ({}), current: () => ids.indexOf(current), sectionEl: () => null,
  });
  return doc;
}

function progressDisplay(current: string, backShown = false, part: "row" | "bars" = "row"): string | undefined {
  const doc = visitorOn(current, backShown);
  const html = doc.documentElement.innerHTML;
  const styles = doc.querySelectorAll("style").map(style => style.textContent).join("");
  // The browser's own [hidden]{display:none} sits under every author rule.
  const css = oneRulePerLine("[hidden]{display:none}" + styles);
  const els = parseDom(html);
  const region = els.find(el => el.attrs.get("data-frame-region") === "progress");
  expect(region).toBeDefined();
  // mini-dom keeps style writes on the node, not in the serialised markup: fold them in as inline style.
  const live = doc.querySelector('[data-frame-region="progress"]')!;
  for (const [prop, value] of Object.entries(live.style)) {
    if (value !== "") region!.inline.set(prop.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), value);
  }
  const target = part === "row" ? region : els.find(el => el.classes.has("lg-frame-progress-main"));
  expect(target).toBeDefined();
  return computedStyle(rulesFor(css, "desktop"), target!, els).get("display")?.value;
}

describe("R5-I progress hidden on chosen screens", () => {
  it("does not draw the progress row on every saved hide-on screen", () => {
    for (const id of hideOn) expect(progressDisplay(id), id).toBe("none");
  });

  it("still draws it on the other screens", () => {
    for (const id of ids.filter(id => !hideOn.includes(id))) expect(progressDisplay(id), id).not.toBe("none");
  });

  // R6-INT: W2-A keeps a showing Back beside a hidden progress row; the bars still never draw there.
  it("with Back showing beside it, a hide-on screen draws no bars and keeps the row for Back", () => {
    for (const id of hideOn) {
      expect(progressDisplay(id, true, "bars"), id).toBe("none");
      expect(progressDisplay(id, true, "row"), id).not.toBe("none");
    }
    for (const id of ids.filter(id => !hideOn.includes(id))) expect(progressDisplay(id, true, "bars"), id).not.toBe("none");
  });
});

describe("R5-I frame colour desktop-only and progress strip in the frame column", () => {
  const bp = getFunnelDesign().breakpoints;
  const css = dynFrameCss(walkFrame(), bp);

  it("drops the frame colour on phones and keeps it on desktop", () => {
    expect(css).toContain(`@media (max-width: ${bp.mobileMax}){#lg-funnel-root [data-frame-region="background"]{background:none}}`);
  });

  it("gives the desktop progress strip the frame column width and colour", () => {
    expect(css).toContain(`@media (min-width: ${bp.desktopMin}){#lg-funnel-root [data-frame-region="progress"]` +
      "{max-width:430px;margin-top:0;padding-top:1rem;background:var(--lg-dyn-role-card_background)}}");
  });

  it("adds nothing for frames without the settings it follows", () => {
    expect(dynFrameCss(null, bp)).toBe("");
    const plain = effectiveFrame("centered").frame;
    expect(dynFrameCss(plain, bp)).not.toContain("progress");
    const image = effectiveFrame("centered", { background: { role: "surface_wash", style: "flat", image_media_id: "m1" },
      mobile: { side_margin_px: 12 } } as never).frame;
    expect(dynFrameCss(image, bp)).toBe("");
  });
});
