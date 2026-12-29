import { chromium } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { mediaCss } from "../src/public/leadgen/dynamic/l2/shared/media-markup";
import { register } from "../src/public/leadgen/dynamic/looks-css";
import { LOOK_SCOPE, lookCss, partLookSheet, themeLookSheet, type Looks, type LookValues } from "../src/public/leadgen/look";
const design = getFunnelDesign();
const bp = design.breakpoints;
const row = { "place.layout": "row", "box.pad.right": 23 };
const sheet = (saved: Looks) => themeLookSheet(LOOK_SCOPE, { saved }, bp);
beforeAll(() => register());
function coverage(place: string, look?: Looks) {
  const node = {
    type: "IconCardAnswerGrid", question_id: "home_cover", look,
    props: { columns: 1, dyn: { answer_media: { place, size: "s" } } },
    choices: [
      { value: "roof", analytics_id: "roof", label: "Roof", icon: "shield" },
      { value: "lodging", analytics_id: "lodging", icon: "shield",
        label: "Temporary housing and furniture storage while your home is being repaired" },
    ],
  };
  const css = sheet({ answer_card: row, answer_text: { "text.align": "left" } }) + partLookSheet(LOOK_SCOPE, [node], bp);
  return `<style>${css}</style><main class="lg-preview" style="max-width:27rem">${renderComponent(node, design)}</main>`;
}
import { describe } from "vitest";
import { dynamicPartCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { readFileSync } from "node:fs";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";

const sections: { id: number; content_json: string }[] =
  JSON.parse(readFileSync(PROD_CONFIG_DIR + "/leadgen_sections.json", "utf8"));

describe("piece 2", () => {
  let browser: import("playwright").Browser, page: import("playwright").Page;
  beforeAll(async () => {
    browser = await chromium.launch();
    page = await browser.newPage();
    const walk = [72,73,74,77,81,83,84,93].map(id => {
      const node = JSON.parse(sections.find(s => s.id === id)!.content_json).components
        .find((p: any) => p.type === "IconCardAnswerGrid");
      node.props = { ...node.props, columns: 1, dyn: { answer_media: { place: "left", size: "s" } } };
      return '<section data-walk="' + id + '">' + renderComponent(node, design) + '</section>';
    });
    const css = funnelChromeCss(design, ".lg-preview") + mediaCss(true) +
      sheet({ answer_card: row, answer_text: { "text.align": "left" } });
    await page.setContent('<!doctype html><style>' + css + '</style><main class="lg-preview" style="max-width:27rem">' +
      walk.join("") + '</main><aside>' + coverage("left") + '</aside>');
  });
  afterAll(async () => browser?.close());

  async function measure(width: number, selector: string) {
    await page.setViewportSize({ width, height: 800 });
    return page.evaluate(`Array.from(document.querySelectorAll("${selector} .lg-card"), card => {
      const title = card.querySelector(".lg-card-title"), style = getComputedStyle(card), text = document.createRange();
      text.selectNodeContents(title);
      const icon = card.querySelector(".lg-card-icon").getBoundingClientRect();
      const edge = card.getBoundingClientRect();
      return { name: title.textContent, end: title.getBoundingClientRect().right,
        inner: edge.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight),
        fits: edge.left >= 0 && edge.right <= innerWidth && icon.left >= edge.left && icon.width > 0 &&
          Array.from(text.getClientRects()).every(r => r.left >= icon.right - .5 && r.right <= edge.right &&
          r.top >= edge.top && r.bottom <= edge.bottom), lines: text.getClientRects().length };
    })`) as Promise<{ name:string; end:number; inner:number; fits:boolean; lines:number }[]>;
  }
  for (const width of [390,1280,375,360]) {
    it(`T475.1-16 P10:HO-142 all Walk labels use remaining width ${width}`, async () => {
      const labels = await measure(width, "main.lg-preview");
      expect(labels).toHaveLength(29);
      for (const label of labels) {
        expect.soft(label.fits, label.name + " overlaps icon or row").toBe(true);
        expect.soft(Math.abs(label.end - label.inner), label.name + " unused width in px").toBeLessThan(1);
      }
    });
    it(`T475.1-17 P10:HO-178 wrap without clipping icons or crossing row bounds ${width}`, async () => {
      const labels = await measure(width, "aside");
      expect(labels.map(l => l.fits)).toEqual([true,true]);
      expect(labels[0]!.lines).toBe(1);
      expect(labels[1]!.lines).toBeGreaterThan(1);
      for (const label of labels) expect(Math.abs(label.end - label.inner), label.name).toBeLessThan(1);
    });
  }

  for (const width of [390,1280]) {
    it(`T475.1-18 P10:SS-S9-07 sample solid fade on page and preview ${width}`, async () => {
      const sample = await browser.newPage({ viewport: { width, height: 800 } });
      try {
        for (const preview of [false,true]) for (const hex of ["#112233", ""]) {
          const css = dynamicPartCss(["l3-stick"]) + sheet({ pinned_bar: hex ? {"box.overlay.colour":hex} : {} });
          const pin = '<button class="lg-continue" data-lg-pin="bottom" data-lg-pin-fade>Continue</button>';
          await sample.setContent('<!doctype html><style>body{background:#ed1866}' + css + '</style>' +
            (preview ? '<main class="lg-preview">' + pin + '</main>' :
              '<main id="lg-funnel-root"><section data-lg-section>' + pin + '</section></main>'));
          const png = await sample.screenshot({clip:{x:0,y:741,width,height:1}});
          const seen = await sample.evaluate(`(async () => {
            const img = new Image(); img.src="data:image/png;base64,${png.toString("base64")}"; await img.decode();
            const canvas = document.createElement("canvas"); canvas.width=innerWidth;
            const ctx=canvas.getContext("2d"); ctx.drawImage(img,0,0);
            return [...new Set(Array.from(new Uint32Array(ctx.getImageData(0,0,innerWidth,1).data.buffer)))];
          })()`);
          // Uniform opaque sRGB here, exact bytes imply delta E zero.
          expect.soft(seen, (preview ? "preview " : "page ") + (hex || "unset white")).toEqual([hex ? 0xff332211 : 0xffffffff]);
        }
      } finally { await sample.close(); }
    });
  }
});
