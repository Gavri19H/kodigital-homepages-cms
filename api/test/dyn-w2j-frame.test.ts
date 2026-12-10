// W2-J: (1) Theme › Progress › Colour reaches the dynamic progress bars; (2) Keep on top = "Timer bar"
// draws the paywall's top Sticky area as the slim timer bar; (3) Screen settings › Back button =
// Hide on this screen (C-8 addition). Shapes are the walk funnel's live stored ones (funnel 41,
// GET /lg/walk 2026-12-10): frame progress dyn_sections + color_role "border", back round_icon
// beside_progress; paywall lgs_01M99E0ZY56BKHT7B44JAP2DJN with Stack q_mxdwxjoh_acu2 stuck to the top.
import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame, type EffectiveFrameConfig } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { flowArea } from "../src/public/leadgen/dynamic/l12/area";
import { timerBarCss } from "../src/public/leadgen/dynamic/l3/timer-bar";
import { progressArea, type ProgressSettings } from "../src/public/leadgen/dynamic/l6/progress-area";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const ids = Array.from({ length: 10 }, (_, i) => `walk${String(i + 1).padStart(2, "0")}`);
const progress: ProgressSettings = { sections: {
  segments: [
    { label: "About You", screens: ids.slice(0, 4) },
    { label: "Your Body", screens: ids.slice(4, 7) },
    { label: "Your Plan", screens: ids.slice(7) },
  ],
  hide_on: [], hide_unmapped: false,
} };

function walkFrame(colorRole?: string): EffectiveFrameConfig {
  return effectiveFrame("centered", {
    progress: { style: "dyn_sections", position: "under_header", width: "content", ...(colorRole && { color_role: colorRole }) },
    back: { style: "round_icon", position: "beside_progress" },
    background: { role: "page_background", style: "flat", image_media_id: null },
  } as never).frame;
}

function visitorOn(current: string, opts: { colorRole?: string; screens?: unknown[] } = {}) {
  ensureDynamicRegistered();
  const sections = ids.map(id => ({ section_public_id: id, components: [] }));
  const frame = renderQuoteFrame({
    frame: walkFrame(opts.colorRole), effectiveTokens: resolveTokens(getFunnelDesign()), sectionCount: ids.length,
    sectionsHtml: "", bannersMountHtml: "", root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  });
  const doc = miniDocument(`<html><head></head><body>${frame}</body></html>`);
  doc.readyState = "loading";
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
  const flow = opts.screens ? { flow: { screens: opts.screens } } : {};
  runtime.c("boot", {
    config: { sections, dyn: { quote: { progress, ...flow } } },
    answers: () => ({}), current: () => ids.indexOf(current), sectionEl: () => null,
  });
  return doc;
}

function fills(doc: ReturnType<typeof miniDocument>): string[] {
  return doc.querySelectorAll("[data-lg-dyn-seg]").map(cell => cell.children[1]!.children[0]!.style.backgroundColor ?? "");
}

describe("W2-J theme progress colour on the dynamic bars", () => {
  it("draws the stored Colour role (walk: Border) on every step fill", () => {
    const drawn = fills(visitorOn("walk05", { colorRole: "border" }));
    expect(drawn).toHaveLength(3);
    for (const colour of drawn) expect(colour).toContain("var(--lg-dyn-role-border");
  });
  it("keeps today's Visuals line colour when the role is the frame default", () => {
    const drawn = fills(visitorOn("walk05"));
    expect(drawn).toHaveLength(3);
    for (const colour of drawn) expect(colour).toBe("var(--lg-primary)");
  });
});

describe("W2-J Screen settings › Back button = Hide on this screen", () => {
  const screens = ["walk08", "walk09", "walk10"].map(section => ({ section, back_button: "hide" }));
  const backHidden = (doc: ReturnType<typeof miniDocument>) =>
    doc.querySelector('[data-frame-region="back"]')!.getAttribute("data-lg-screen-hidden") !== null;
  it("hides the frame Back (beside the progress) on the saved screens only", () => {
    expect(backHidden(visitorOn("walk08", { screens }))).toBe(true);
    expect(backHidden(visitorOn("walk10", { screens }))).toBe(true);
    expect(backHidden(visitorOn("walk07", { screens }))).toBe(false);
  });
  it("absent setting = today: Back drawn on every screen", () => {
    for (const id of ids) expect(backHidden(visitorOn(id, { screens: [{ section: id, report_name: "x" }] }))).toBe(false);
  });
  it("is stored, validated and published only when saved", () => {
    const section = "lgs_01M99E0ZY56BKHT7B44JAP2DJN";
    expect(flowArea.validate({ v: 1, screens: [{ section, back_button: "hide" }] })).toEqual([]);
    expect(flowArea.validate({ v: 1, screens: [{ section, back_button: "show" }] }).map(issue => issue.code))
      .toContain("invalid_screen_back_button");
    const saved = flowArea.project!({ v: 1, screens: [{ section, back_button: "hide" }] }) as {
      screens: Array<Record<string, unknown>>; progress_pack?: string;
    };
    expect(saved.screens[0]).toEqual({ section, back_button: "hide" });
    expect(saved.progress_pack).toMatch(/^\/lg\/runtime\/dyn\/l6-progress\./);
    const absent = flowArea.project!({ v: 1, screens: [{ section, report_name: "paywall" }] }) as {
      screens: Array<Record<string, unknown>>; progress_pack?: string;
    };
    expect(absent.screens[0]).toEqual({ section, report_name: "paywall" });
    expect(absent.progress_pack).toBeUndefined();
  });
});

// The paywall's stored top area: kicker, two value Columns (one shown by rule), words Columns, button.
const paywall = {
  section_public_id: "lgs_01M99E0ZY56BKHT7B44JAP2DJN",
  components: [
    { type: "Subheadline", question_id: "q_bound_subheadline", props: {} },
    { type: "Stack", question_id: "q_mxdwxjoh_acu2", props: {}, dyn: { stick: { to: "top" } } },
    { type: "TextBlock", question_id: "q_mxdwwxp5_dcef", props: { role: "category_label", text: "BLACK FRIDAY DISCOUNT" } },
    { type: "Columns", question_id: "q_mxegndso_kcqi", props: {} },
    { type: "ContinueButton", question_id: "q_mxdwxmv0_8gnd", props: { label: "GET MY PLAN" } },
  ],
};
const flowWith = (screens: unknown[]) => ({ quote: { flow: { screens } } });

describe("W2-J Keep on top = Timer bar", () => {
  it("draws the paywall's top Sticky area as a slim one-row bar", () => {
    const css = timerBarCss({
      sections: [paywall], dyn: flowWith([{ section: paywall.section_public_id, keep_on_top: "timer_bar" }]),
    });
    const part = '#lg-funnel-root [data-lg-section-id="lgs_01M99E0ZY56BKHT7B44JAP2DJN"] [data-question-id="q_mxdwxjoh_acu2"]';
    expect(css).toContain(`${part}{display:grid!important;grid-template-columns:minmax(0,1fr) auto;`);
    expect(css).toContain(`${part}>:is(.lg-btn,button,a){grid-column:2;`);
    expect(css).toContain(`${part} .lg-columns:not([hidden]){display:flex!important;`);
  });
  it("adds nothing when no screen stores Timer bar, or when the screen has a Timer part", () => {
    expect(timerBarCss({ sections: [paywall], dyn: flowWith([{ section: paywall.section_public_id, keep_on_top: "progress" }]) })).toBe("");
    expect(timerBarCss({ sections: [paywall], dyn: {} })).toBe("");
    const withTimer = { ...paywall, components: [...paywall.components, { type: "Timer", question_id: "q_t" }] };
    expect(timerBarCss({ sections: [withTimer], dyn: flowWith([{ section: paywall.section_public_id, keep_on_top: "timer_bar" }]) })).toBe("");
  });
});
