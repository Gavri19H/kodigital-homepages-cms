import { readFileSync } from "node:fs";
import { chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { LOOK_SCOPE, partLookSheet, themeLookSheet } from "../src/public/leadgen/look/css";
import { nodesWithOldLooks } from "../src/public/leadgen/look/precedence";
import type { Looks } from "../src/public/leadgen/look/shape";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { walk } from "./helpers/dyn-t409-walk";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";

const rows: { id: number; section_name: string }[] = JSON.parse(readFileSync(PROD_CONFIG_DIR + "/leadgen_sections.json", "utf8"));
const screens = new Map(rows.filter(r => /^Walk \d\d /.test(r.section_name)).map(r => [r.section_name.slice(5,7), walk(r.id)]));
type Obj = Record<string, any>;
const tokens = resolveTokens(getFunnelDesign(), { card_defaults: { border_width_px: 0 } });
const { design } = tokens;
const { frame } = effectiveFrame("centered", { header: { enabled: false }, back: { style: "hidden" } });
const chrome = funnelChromeCss(design, undefined, { frameRegions: true });

function render(parts: Obj[], fields: Obj, looks: Looks = {}) {
  const { sections } = makeResolved([{ public_id: "screen", content_version: 1 }]);
  const nodes = nodesWithOldLooks(parts as LeadgenComponentNode[], { funnel: looks });
  Object.assign(sections[0]!.section, fields, { content_json: JSON.stringify({ components: nodes }) });
  const html = renderQuoteFrame({
    effectiveTokens: tokens, frame, sectionCount: sections.length, bannersMountHtml: "",
    sectionsHtml: renderVariantSectionsHtml(sections, design, frame, tokens.theme_controls),
    root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  });
  const sheet = themeLookSheet(LOOK_SCOPE, { funnel: looks }, design.breakpoints, { design }) +
    partLookSheet(LOOK_SCOPE, nodes, design.breakpoints);
  return `<!doctype html><style>${sheet}${chrome}</style>${html}`;
}

describe("piece 8", () => {
  let browser: Awaited<ReturnType<typeof chromium.launch>>;
  beforeAll(async () => { browser = await chromium.launch(); });
  afterAll(async () => { await browser?.close(); });
  for (const width of [390, 1280]) {
    let page: Page;
    const load = async (html: string) => {
      page ??= await browser.newPage({ viewport: { width, height: 900 } });
      await page.setContent(html, { waitUntil: "domcontentloaded" });
    };
    const drawings = new Map<string, Promise<Obj[]>>();
    function edges(id: string) {
      if (!drawings.has(id)) drawings.set(id, (async () => {
        const screen = screens.get(id)!;
        const chip = id === "04";
        await load(render(screen.parts, screen.fields, { [chip ? "chip" : "headline"]: { "place.above": 13 } }));
        const measure = () => page.evaluate((selector: string) => {
          const first = document.querySelector(selector)!, progress = document.querySelector(".lg-frame-progress")!;
          const empty = document.querySelector(".lg-question-card > p.lg-subheadline:empty");
          return { gap: first.getBoundingClientRect().top - progress.getBoundingClientRect().bottom,
            margins: empty && [getComputedStyle(empty).marginTop, getComputedStyle(empty).marginBottom] };
        }, chip ? ".lg-category" : "h2.lg-text-heading");
        const settled = await measure();
        await page.locator("[data-lg-choice]").first().click();
        return [settled, await measure()];
      })());
      return drawings.get(id)!;
    }

    it(`T476.1-7 P10:HO-156 Walk 07 and 08 empty titles settled and tapped ${width}`, async () => {
      for (const id of ["07", "08"]) for (const [i, seen] of (await edges(id)).entries()) {
        expect.soft(seen.margins, `Walk ${id} ${i ? "tap" : "open"} margin=${seen.margins}, expected zero`).toEqual(["0px","0px"]);
        expect.soft(seen.gap, `Walk ${id} first gap after setting 13`).toBeCloseTo(13, 0);
      }
    });
    it(`T476.1-8 P10:HO-175 chip and heading first visible edge ${width}`, async () => {
      for (const id of ["04","07","08"]) for (const [i, seen] of (await edges(id)).entries())
        expect.soft(Math.abs(seen.gap-13), `Walk ${id} ${i ? "tap" : "open"} gap=${seen.gap}, expected 13±0.5px`).toBeLessThanOrEqual(0.5);
    });

    it(`T476.1-9 P10:ST-026 Terms label keeps its margin when answer spacing changes ${width}`, async () => {
      const terms = [{ type: "TwoButtonYesNo", question_id: "terms", internal_field: "terms",
        props: { label: "I agree to the Terms" } }];
      const margin = async (looks: Looks) => {
        await load(render(terms, {}, looks));
        return page.locator(".lg-label:has(+ .lg-yesno)").evaluate(el => getComputedStyle(el).marginBottom);
      };
      const baseline = await margin({}), seen = await margin({ answer_text: { "place.above": 17 } });
      expect(parseFloat(baseline), "Opened Terms, expected nonzero label margin").toBeGreaterThan(0);
      expect(seen, `Set answer_text above 17, label margin ${seen}, expected ${baseline}`).toBe(baseline);
    });

    it(`T476.1-13 P10:HO-163 outer picture gaps with overlapping image layers ${width}`, async () => {
      for (const id of ["09","31","34","35"]) {
        const picture = screens.get(id)!.parts.find(p => p.type === "ImageBlock")!;
        const copy = (question_id: string) => ({ type: "TextBlock", question_id, props: { role: "body", text: "Walk" } });
        await load(render([copy("before"), picture, copy("after")], {}, { picture: { "place.above": 13, "place.below": 19 } }));
        const actual = await page.locator(".lg-image-block").evaluate(el => {
          const box = el.getBoundingClientRect(), img = el.querySelector(".lg-image-block-img")!;
          const css = getComputedStyle(img);
          return [Math.round(box.top - el.previousElementSibling!.getBoundingClientRect().bottom),
            Math.round(el.nextElementSibling!.getBoundingClientRect().top - box.bottom), css.marginTop, css.marginBottom];
        });
        expect.soft(actual, `Walk ${id} set picture gaps 13/19, saw ${actual}, expected no inner gap`).toEqual([13,19,"0px","0px"]);
      }
    });

    it(`T476.1-21 P10:R7-101 stored Walk helpers render in Light at 14px ${width}`, async () => {
      for (const id of ["04","07","10","11","13","16","17"]) {
        const { parts, fields } = screens.get(id)!;
        await load(render(parts, fields));
        const text = id === "04" ? parts[3]!.props.text : id === "07" ? parts[2]!.props.text : fields.subheadline_text;
        const actual = await page.getByText(text, { exact: true }).evaluateAll(els => els.map(el => {
          const css = getComputedStyle(el);
          return [css.fontWeight, css.fontSize, el.getBoundingClientRect().height > 0];
        }));
        expect.soft(actual, `Opened Walk ${id} helper, saw ${JSON.stringify(actual)}, expected visible 300 14px`).toEqual([["300","14px",true]]);
      }
    });

    it(`T476.1-23 P10:HO-145 Walk TextBlock sizes beat a shared 27px role ${width}`, async () => {
      const theme = Object.fromEntries(["headline","body_text","helper_text","chip"].map(role => [role, { "text.size": 27 }]));
      const cases: Obj[] = [];
      for (const [id, screen] of screens) {
        function collect(parts: Obj[]): Obj[] {
          return parts.flatMap(p => p.type === "TextBlock" && ["heading","body","helper","category_label"].includes(p.props.role)
            ? [p] : collect(p.children ?? []));
        }
        const part = collect(screen.parts)[0];
        if (part) cases.push({ ...part, question_id: "walk_" + id,
          props: { ...part.props, dyn: { ...part.props.dyn, text_look: { size_px: 16 + cases.length % 9 } } } });
      }
      expect(cases.length, "Walk screens with a TextBlock").toBeGreaterThanOrEqual(26);
      await load(render(cases, {}, theme));
      const sizes = await page.evaluate((ids: string[]) => ids.map(id => {
        const el = document.querySelector('[data-question-id="'+id+'"],[data-lg-dyn-id="'+id+'"]');
        return el && getComputedStyle(el).fontSize;
      }), cases.map(p => p.question_id));
      cases.forEach((p,i) => expect.soft(sizes[i], `Opened ${p.question_id} under 27px theme, saw ${sizes[i]}, expected own size`)
        .toBe(p.props.dyn.text_look.size_px + "px"));
    });
  }
});
