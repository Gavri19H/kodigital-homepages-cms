// W3 items 3 + 4 (B/R4/B4-wf2 + B-r4b gaps.md).
// 3. Back button "Where" had no "In the header, left of the logo" (catalogue theme-frame Back button › Where; walk-fit
//    I2 draws the arrow in the logo row). New additive back.position "in_header": the header region opens with the back
//    region in its own grid column; a header off falls back under the header, like Beside the progress.
// 4. Card Background = None still drew the base sheet's 1px hairline (no way to have no border); two store cards in a
//    Columns part inside a Card ran ~34 px past the Card on desktop (Walk 38). Background None now draws no border, and on
//    a dynamic page each column may shrink to its track.
import { describe, expect, it } from "vitest";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { DYN_ANSWER_PAGE_CSS } from "../src/public/leadgen/designs/theme-dyn";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame, validateFrameConfig, type FrameConfig } from "../src/public/leadgen/designs/frames";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";

const TOKENS = resolveTokens(defaultFunnelDesign);
const ROOT = { funnelId: "lgf_0000000000000000000000W301", funnelVariantId: "lgn_0000000000000000000000W302", quoteId: "lgq_0000000000000000000000W303", contentVersion: 1 };

function render(patch: FrameConfig, progressCounter?: unknown): string {
  const { frame, problems } = effectiveFrame("centered", patch);
  expect(problems).toEqual([]);
  return renderQuoteFrame({
    effectiveTokens: TOKENS, frame, siteBranding: null, sectionsHtml: "", bannersMountHtml: LG_BANNERS_MOUNT_HTML, sectionCount: 12,
    root: ROOT, ...(progressCounter ? { progressCounter } : {}),
  } as never);
}

describe("item 3: Back in the header row", () => {
  it("the catalogue row offers it and the editor maps it to back.position in_header", () => {
    const where = CATALOGUE.find(entry => entry.id === "theme-frame")!.controls
      .flatMap(function flat(c): typeof c[] { return [c, ...((c as { items?: typeof c[] }).items ?? []).flatMap(flat)]; })
      .find(c => c.id === "theme-frame/background/back-button/where")!;
    expect(where.options!.map(o => o.label)).toContain("In the header, left of the logo");
    expect(validateFrameConfig({ back: { position: "in_header", style: "icon_text" } }).problems.filter(p => p.severity === "error")).toEqual([]);
  });

  it("draws the back region first inside the header region, once, with its grid column", () => {
    const html = render({ back: { position: "in_header", style: "icon_text" } });
    const header = html.indexOf('data-frame-region="logo"'); // the centred template's header region
    const back = html.indexOf('data-frame-region="back"');
    const logo = html.indexOf("lg-frame-logo-fallback", header);
    expect(header).toBeGreaterThan(-1);
    expect(back).toBeGreaterThan(header);
    expect(logo === -1 || back < logo).toBe(true);
    expect([...html.matchAll(/data-frame-region="back"/g)]).toHaveLength(1);
    expect(html).toContain("lg-frame-header--back");
    expect(html).toContain('.lg-frame-header.lg-frame-header--back{display:grid;grid-template:"back logo ." / minmax(max-content,1fr)');
  });

  it("keeps the counter on the far side when the header shows one", () => {
    const html = render({ back: { position: "in_header", style: "text" } }, { place: "header", format: "number", side: "right", hide_on: [] });
    expect(html).toContain('grid-template:"back logo counter"');
  });

  it("falls back under the header when the header is off; other positions are unchanged", () => {
    const off = render({ back: { position: "in_header" }, header: { enabled: false } });
    expect(off).toContain("lg-frame-back--pos-in_header");
    expect(off).not.toContain("lg-frame-header--back");
    for (const position of ["under_header_left", "in_card", "below_card", "footer", "beside_progress"] as const) {
      const html = render({ back: { position } });
      expect(html).not.toContain("lg-frame-header--back");
    }
  });
});

describe("item 4: Card with Background None, and columns inside a Card", () => {
  const design = getFunnelDesign("default");
  // Walk 38 outer card (live 2026-12-10, q_mxhe2oah_d0wc): background None, shadow None, small inner space.
  const outer = { type: "CardPanel", question_id: "q_mxhe2oah_d0wc", props: { background: "transparent", shadow: "none", padding: "s" }, children: [] };

  it("Background None draws no border on a dynamic page; the Card HTML itself is unchanged (classic pin)", () => {
    const html = renderComponent(outer as never, design);
    expect(html).toContain("background:transparent;box-shadow:none");
    expect(html).not.toContain("border:");
    expect(DYN_ANSWER_PAGE_CSS).toContain('#lg-funnel-root .lg-card-panel[style*="background:transparent;"]{border:none}');
    // Outline only paints the same transparent fill but keeps its inline border, which outranks the rule.
    expect(renderComponent({ ...outer, props: { background: "outline" } } as never, design)).toMatch(/background:transparent;border:[^;"]*solid/);
  });

  it("a served dynamic page lets each column shrink to its track", () => {
    expect(DYN_ANSWER_PAGE_CSS).toContain("#lg-funnel-root .lg-columns>*{min-width:0}");
  });
});
