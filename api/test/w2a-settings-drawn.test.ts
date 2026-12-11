// W2-A: three settings the walk build saved and read back but the visitor page
// never drew (evidence B/R4/B2-1b gaps.md): the hidden progress row beside
// Back, text Alignment Centre, and Picture corners Rounded. Node shapes are the
// stored ones (public /lg/walk HTML and prod-snapshot-3 leadgen_sections).
import { existsSync } from "node:fs";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { progressArea } from "../src/public/leadgen/dynamic/l6/progress-area";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";

const RECORD: ThemeRecord = {
  id: "thm_w2a_walk",
  name: "Walk",
  roles: {
    brand_primary: "#0F1F3D", accent: "#369FFF", page_bg: "#EDF4FB", card: "#FFFFFF",
    text: "#0F1F3D", success: "#4ADE80", error: "#E8604A",
  },
  typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
  controls: { field_height: "large", button_size: "l", corners: "rounded" },
};
type Node = Parameters<typeof renderComponent>[0];
type Design = Parameters<typeof renderComponent>[1];
const themed = () => resolveTokens(getFunnelDesign(), null, null, RECORD).design as unknown as Design;
const classic = () => resolveTokens(getFunnelDesign()).design as unknown as Design;

// Walk screen 06 (lgs_01M99F5W4R1CE1R13VZHHHH4H6), as stored after the build set Centre.
const TEXTS: Node[] = [
  { type: "TextBlock", question_id: "q_mxdxmj5d_jf17", props: { role: "heading", text: "150–300" }, layout: { align: "center" } },
  { type: "TextBlock", question_id: "q_mxdxmkon_klqt", props: { role: "body", text: "fewer calories burned per day after 35" },
    design_overrides: { featureColor: "text_muted" }, layout: { align: "center" } },
  { type: "TextBlock", question_id: "q_mxdxmnfb_brkb", props: { role: "helper", text: "That's up to 5+ lbs per year" },
    design_overrides: { featureColor: "text_muted" }, layout: { align: "center" } },
  { type: "TextBlock", question_id: "q_mxdxp4n1_pwy", props: { role: "category_label", text: "🎯 Goal reached!" },
    design_overrides: { featureColor: "success" }, layout: { align: "center" } },
] as Node[];
// Walk screen 02 picture, exactly as published.
const PICTURE = {
  type: "ImageBlock", question_id: "q_mxdy82d2_gukm",
  props: { logoMediaId: "2026/12/08/3202b302-4689-4e08-b628-1ec9037523c6.webp", alt: "Women walking together" },
  design_overrides: { corners: "rounded" },
} as Node;

const strip = (node: Node, key: "layout" | "design_overrides"): Node => {
  const { [key]: _drop, ...rest } = node as Record<string, unknown>;
  return rest as Node;
};

// The page callbacks run in Chromium; the test program has no DOM library.
type El = { hidden: boolean; classList: { contains(name: string): boolean }; getBoundingClientRect(): { height: number };
  querySelector(selector: string): El | null };
declare const document: { querySelector(selector: string): El | null; querySelectorAll(selector: string): ArrayLike<El> };
declare function getComputedStyle(el: El): { textAlign: string; borderTopLeftRadius: string; visibility: string };

// Chromium runs only where its browser is installed (the local gate); the CI runner installs none, so the
// Chromium checks skip there, as every other resource-gated test here does (describe/it.skipIf on existsSync).
const hasBrowser = existsSync(chromium.executablePath());
let browser: Browser;
beforeAll(async () => { if (hasBrowser) browser = await chromium.launch(); });
afterAll(async () => { await browser?.close(); });

async function measure<T>(width: number, html: string, probe: () => T): Promise<T> {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  try {
    await page.setContent(`<!doctype html><html><head></head><body>${html}</body></html>`);
    return await page.evaluate(probe);
  } finally {
    await page.close();
  }
}

describe("text Alignment draws on a themed funnel", () => {
  it("renders text-align from layout.align for heading, body, helper and category lines", () => {
    for (const node of TEXTS) expect(renderComponent(node, themed())).toContain("text-align:center");
    const left = { ...TEXTS[0], layout: { align: "start" } } as Node;
    expect(renderComponent(left, themed())).toContain("text-align:left");
  });

  it("keeps classic bytes: no theme record, or no stored align, renders unchanged", () => {
    for (const node of TEXTS) {
      expect(renderComponent(node, classic())).toBe(renderComponent(strip(node, "layout"), classic()));
      expect(renderComponent(strip(node, "layout"), themed())).not.toContain("text-align");
    }
  });

  it.skipIf(!hasBrowser).each([390, 1280])("Chromium %ipx: each line computes text-align center", async width => {
    const html = `<div style="width:100%">${TEXTS.map(node => renderComponent(node, themed())).join("")}</div>`;
    const aligns = await measure(width, html, () =>
      Array.from(document.querySelectorAll("[data-question-id]")).map(el => getComputedStyle(el).textAlign));
    expect(aligns).toEqual(["center", "center", "center", "center"]);
  });
});

describe("Picture corners draw on a themed funnel with no Shapes corner", () => {
  it("puts the stored corner on the picture itself", () => {
    expect(renderComponent(PICTURE, themed())).toMatch(/<img class="lg-image-block-img"[^>]*style="border-radius:8px"/);
  });

  it("keeps classic bytes and the unauthored themed picture unchanged", () => {
    expect(renderComponent(PICTURE, classic())).toBe(renderComponent(strip(PICTURE, "design_overrides"), classic()));
    expect(renderComponent(strip(PICTURE, "design_overrides"), themed())).not.toContain("border-radius");
  });

  it.skipIf(!hasBrowser).each([390, 1280])("Chromium %ipx: the picture computes an 8px radius", async width => {
    const html = renderComponent(PICTURE, themed()).replace(/ src="[^"]*"| srcset="[^"]*"/g, "")
      .replace("<img ", '<img width="300" height="200" ');
    const radius = await measure(width, html, () => getComputedStyle(document.querySelector("img")!).borderTopLeftRadius);
    expect(radius).toBe("8px");
  });
});

describe("a hidden progress row beside Back", () => {
// Verbatim from the published /lg/walk page (content version 56): the frame's Back-beside-progress
  // rules and the progress row with its Back button.
  const LIVE_ROW = '<div id="lg-funnel-root" class="lg-frame lg-frame--centered" data-frame-template="centered"><style>' +
    "#lg-funnel-root .lg-frame-progress--with-back{display:flex;align-items:center;gap:0.5rem}" +
    "#lg-funnel-root .lg-frame-progress--with-back>.lg-frame-back{margin:0;padding:0;max-width:none;flex:0 0 auto}" +
    "#lg-funnel-root .lg-frame-progress--with-back .lg-back[hidden]{display:inline-flex;visibility:hidden}" +
    "</style>" +
    '<div class="lg-frame-region lg-frame-progress lg-frame-progress--dyn_sections lg-frame-progress--w-content lg-frame-progress--th-m ' +
    'lg-frame-progress--role-brand_primary lg-frame-progress--align-center lg-frame-progress--with-back lg-frame-progress--sticky" ' +
    'data-frame-region="progress"><div class="lg-frame-region lg-frame-back lg-frame-back--round_icon lg-frame-back--pos-beside_progress" ' +
    'data-frame-region="back" data-history-fallback="true"><button type="button" class="lg-back" data-component-type="BackButton" ' +
    'data-question-id="frame_back" data-lg-back style="--lg-back-ink:#0F1F3D" aria-label="Back"><span aria-hidden="true">&#8592;</span> Back</button></div>' +
    '<div class="lg-frame-progress-main"><div class="lg-progress" data-lg-dyn-progress="dyn_sections"></div></div></div></div>';
  const progress = {
    sections: {
      segments: [{ label: "About you", screens: ["s1", "s2", "s3"] }],
      hide_on: ["s2"], hide_unmapped: false, count_current: false,
    },
  };

  async function boot(width: number, backShown: boolean, backHiddenHere = false) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    try {
      await page.setContent(`<!doctype html><html><head></head><body>${LIVE_ROW}</body></html>`);
      const packs = progressArea.packs.map(name => LG_DYN_PACKS[name]!.js);
      return await page.evaluate(({ engineJs, packs, progress, backShown, backHiddenHere }) => {
        (0, eval)(engineJs);
        for (const js of packs) (0, eval)(js);
        const back = document.querySelector(".lg-back");
        if (back) back.hidden = !backShown;
        const sections = ["s1", "s2", "s3"].map(id => ({ section_public_id: id, components: [] }));
        (globalThis as unknown as { __LG_DYN__: { c(hook: string, engine: unknown): void } }).__LG_DYN__.c("boot", {
          config: { sections, dyn: { quote: { progress, ...(backHiddenHere && { flow: { screens: [{ section: "s2", back_button: "hide" }] } }) } } }, answers: () => ({}), current: () => 1, sectionEl: () => null,
        });
        const region = document.querySelector('[data-frame-region="progress"]')!;
        const main = region.querySelector(".lg-frame-progress-main");
        return {
          withBack: region.classList.contains("lg-frame-progress--with-back"),
          hidden: region.hidden,
          regionHeight: region.getBoundingClientRect().height,
          barsHeight: main ? main.getBoundingClientRect().height : -1,
          backVisible: back ? back.getBoundingClientRect().height > 0 && getComputedStyle(back).visibility !== "hidden" : false,
        };
      }, { engineJs: LG_DYN_ENGINE_JS, packs, progress, backShown, backHiddenHere });
    } finally {
      await page.close();
    }
  }

  it.skipIf(!hasBrowser).each([390, 1280])("Chromium %ipx: with Back showing, only Back stays; the bars take no space", async width => {
    const row = await boot(width, true);
    expect(row).toMatchObject({ withBack: true, hidden: true, barsHeight: 0, backVisible: true });
  });

  it.skipIf(!hasBrowser).each([390, 1280])("Chromium %ipx: with Back hidden too, the whole row takes no space", async width => {
    const row = await boot(width, false);
    expect(row).toMatchObject({ withBack: true, hidden: true, regionHeight: 0 });
  });

  // R6-INT: W2-J's per-screen Back hide on the same screen counts as Back hidden: the row takes no space.
  it.skipIf(!hasBrowser).each([390, 1280])("Chromium %ipx: with Back hidden on this screen (Screen settings), the whole row takes no space", async width => {
    const row = await boot(width, true, true);
    expect(row).toMatchObject({ withBack: true, hidden: true, regionHeight: 0, backVisible: false });
  });
});
