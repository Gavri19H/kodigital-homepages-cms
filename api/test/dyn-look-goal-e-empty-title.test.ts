import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { parse, type Rule } from "postcss";
import { expect, it, onTestFinished } from "vitest";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { LOOK_SCOPE, lookSideCss, themeLookSheet } from "../src/public/leadgen/look/css";
import type { Looks } from "../src/public/leadgen/look/shape";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";

// A borderless card lets us measure the gap directly between the two drawn edges.
const tokens = resolveTokens(getFunnelDesign(), { card_defaults: { border_width_px: 0 } });
const { design } = tokens;
const { frame } = effectiveFrame("centered", { header: { enabled: false }, back: { style: "hidden" } });
const chrome = funnelChromeCss(design, undefined, { frameRegions: true });
const gap = 13;
const afterProgress = { headline: { "place.above_after.progress_row": gap } };
const above = { headline: { "place.above": gap } };

function render(subheadline: string | null, looks?: Looks) {
  const { sections } = makeResolved([{ public_id: "screen", content_version: 1 }]);
  const { section } = sections[0]!;
  section.headline_text = "Question";
  section.subheadline_text = subheadline;
  section.content_json = JSON.stringify({ components: [
    { type: "Subheadline", question_id: "intro", bind: "section_subheadline" },
    { type: "QuestionHeadline", question_id: "title", bind: "section_headline" },
    { type: "Subheadline", question_id: "tail", bind: "section_subheadline" },
  ] });
  const html = renderQuoteFrame({
    effectiveTokens: tokens, frame, sectionCount: sections.length, bannersMountHtml: "",
    sectionsHtml: renderVariantSectionsHtml(sections, design, frame, tokens.theme_controls),
    root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
  });
  const sheet = looks ? themeLookSheet(LOOK_SCOPE, { funnel: looks }, design.breakpoints, { design }) : "";
  return `<!doctype html><style>${sheet}${chrome}</style>${html}`;
}

it("resets only the vertical margins of skipped titles on the first shown path of a top gap", () => {
  const empty = ":is(h1.lg-headline,p.lg-subheadline):empty";
  function resets(looks: Looks) {
    const found: Rule[] = [];
    parse(lookSideCss(LOOK_SCOPE, looks, design.breakpoints)).walkRules(rule => {
      if (rule.selector.includes(empty)) found.push(rule);
    });
    return found;
  }
  expect(resets({ headline: { "place.below": gap } })).toHaveLength(0);
  for (const looks of [above, afterProgress]) {
    const rules = resets(looks);
    expect(rules).toHaveLength(1);
    const rule = rules[0]!;
    expect(rule.selector).toContain(".lg-question-card");
    expect(rule.selector).toContain("h2.lg-text-heading");
    expect(rule.selector).toContain(":nth-child(1 of ");
    expect(rule.nodes.map(n => n.toString())).toEqual(["margin-top:0!important", "margin-bottom:0!important"]);
    if (looks === afterProgress) {
      // The normal after scope excludes every skipped element, including the title itself.
      const block = rule.parent;
      expect(block?.type === "atrule" && block.params).toContain(".lg-frame-progress");
      expect(block?.type === "atrule" && block.params.split(" to ")[1]).toContain(empty);
    }
  }
});

const itWithBrowser = it.skipIf(!existsSync(chromium.executablePath()));
itWithBrowser("draws the stored gap after progress across only a leading empty title", async () => {
  const browser = await chromium.launch();
  onTestFinished(() => browser.close());
  const page = await browser.newPage();
  const measure = async (html: string) => {
    await page.setContent(html);
    return page.evaluate(`(() => {
      const progress = document.querySelector(".lg-frame-progress");
      const [intro, tail] = document.querySelectorAll(".lg-question-card > p.lg-subheadline");
      const title = document.querySelector(".lg-question-card > h1.lg-headline");
      const rect = title.getBoundingClientRect();
      return {
        gap: rect.top - progress.getBoundingClientRect().bottom,
        top: getComputedStyle(title).marginTop, left: rect.left, width: rect.width,
        intro: getComputedStyle(intro).marginBottom, tail: getComputedStyle(tail).marginBottom,
      };
    })()`) as Promise<{ gap: number; top: string; left: number; width: number; intro: string; tail: string }>;
  };
  const baseline = await measure(render(null));
  expect(baseline.intro).toBe(design.subheadline.marginBottom);
  expect(await measure(render(null, { headline: { "place.above_after.button": gap } }))).toEqual(baseline);
  expect(await measure(render("Introduction", afterProgress))).toEqual(await measure(render("Introduction")));
  const expected = { ...baseline, gap, top: `${gap}px`, intro: "0px" };
  expect(await measure(render(null, afterProgress))).toEqual(expected);
  expect(await measure(render(null, above))).toEqual(expected);
}, 30_000);

it("leaves the page byte-identical without a stored gap", () => {
  expect(render(null, { headline: {} })).toBe(render(null));
});
