import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { parse } from "postcss";
import { beforeAll, expect, it } from "vitest";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { mediaCss } from "../src/public/leadgen/dynamic/l2/shared/media-markup";
import { register } from "../src/public/leadgen/dynamic/looks-css";
import { LOOK_SCOPE, lookCss, partLookSheet, themeLookSheet, type Looks, type LookValues } from "../src/public/leadgen/look";
import { __parkLookExtrasForTests, lookRoleExtras } from "../src/public/leadgen/look/extras";
import { parseHtml } from "./helpers/mini-dom";

const design = getFunnelDesign();
const bp = design.breakpoints;
const row = { "place.layout": "row", "box.pad.right": 23 };
const sheet = (saved: Looks) => themeLookSheet(LOOK_SCOPE, { saved }, bp);
const withoutExtras = <T>(draw: () => T) => {
  const restore = __parkLookExtrasForTests();
  try { return draw(); } finally { restore(); }
};

beforeAll(() => register());

it("keeps default sheets byte-identical and requires a measured inner edge on a row", () => {
  const unmeasured: LookValues[] = [{}, { "place.layout": "row" }, { "box.pad.right": 10 },
    { ...row, "box.pad.right": "md" }, { ...row, "box.pad.right": -5 }];
  const draw = () => [
    sheet({}), sheet({ answer_text: { "text.weight": 600 } }),
    ...unmeasured.map(answer_card => sheet({ answer_card })),
  ];
  expect(draw()).toEqual(withoutExtras(draw));
  expect(mediaCss(true)).not.toContain("flex-grow");
  const blocked: LookValues[] = [{ "place.layout": "stack" }, { "place.layout@desktop": "grid" },
    { "text.align": "center" }, { "place.content_align": "center" }, { "text.align@phone": "center" }];
  for (const override of blocked) {
    expect(sheet({ answer_card: { ...row, ...override } })).not.toContain("flex-grow");
  }
});

it("registers once and grows only direct titles opposite the stored inset in theme and part scopes", () => {
  register();
  const growth = (css: string) => {
    const selectors: string[] = [];
    parse(css).walkRules(rule => {
      rule.walkDecls("flex-grow", decl => {
        expect(decl.value).toBe("var(--lg-l2-title-grow,1)");
        selectors.push(rule.selector);
      });
    });
    expect(selectors).toHaveLength(1);
    expect(selectors[0]).toContain("> .lg-card-title");
    expect(selectors[0]).toContain("[data-l2-tile]");
    expect(selectors[0]).toContain(".lg-card-icon:not(:empty)");
    expect(selectors[0]).not.toMatch(/\[style|lg-btn|data-l9-plan/);
    return selectors[0]!;
  };
  const left = growth(sheet({ answer_card: row }));
  expect(left).toContain("[data-l2-place=left]");
  expect(left).not.toContain("[data-l2-place=right]");
  const cards = parseHtml(coverage("left")).querySelectorAll('.lg-card-grid[data-l2-place="left"] .lg-card[data-lg-choice]');
  expect(cards).toHaveLength(2);
  for (const card of cards) {
    expect(card.querySelector(".lg-card-icon svg")).toBeTruthy();
    expect(card.querySelector(".lg-card-title")?.parentNode).toBe(card);
  }
  const partScope = '[data-lg-look="0123456789ab"]';
  const right = growth(lookCss(LOOK_SCOPE, { answer_card: { "place.layout": "row", "box.pad.left": 0 } }, bp, { partScope }));
  expect(right).toContain("[data-l2-place=right]");
  expect(right).not.toContain("[data-l2-place=left]");
  expect(right).toContain(`${LOOK_SCOPE} .lg-card-grid${partScope}`);
  expect(right).toContain(`${LOOK_SCOPE} ${partScope} .lg-card-grid`);
  for (const role of ["answer_card", "answer_text"]) expect(lookRoleExtras(role)).toHaveLength(1);
  expect(lookRoleExtras("answer_card")[0]!.css({}, [`${LOOK_SCOPE} .lg-card-grid > .lg-card[data-lg-choice]`])).toBe("");
});

const centered = { answer_text: { "text.align": "center" } };
const fixed = { answer_text: { "size.width": "113px" } };
const boxed = { answer_text: { "box.fill.colour": "#FAFCED" } };

it("respects centered and boxed titles when the row and alignment come from different levels", () => {
  const overrides: Looks[] = [centered, fixed, boxed, { answer_text: { "place.content_align": "center" } },
    { answer_text: { "size.width@desktop": "40%" } }, { answer_card: { "place.layout": "stack" } },
    { answer_card: { "place.content_align": "center" } }];
  for (const look of overrides) {
    expect(partLookSheet(LOOK_SCOPE, [{ look }], bp)).toContain("--lg-l2-title-grow:0");
  }
  // The grid can also supply the row and inherit alignment from the theme.
  expect(sheet({ answer_card: { "text.align": "center" } })).toContain("--lg-l2-title-grow:0");
  expect(sheet({ answer_card: row, ...centered })).toContain("--lg-l2-title-grow:0");
});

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

it.skipIf(!existsSync(chromium.executablePath()))("aligns short and wrapping home insurance labels without moving icons or glyphs", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const base = `<!doctype html><style>${funnelChromeCss(design, ".lg-preview")}${mediaCss(true)}</style>`;
    const measure = async (html: string) => {
      await page.setContent(base + html);
      return page.evaluate(`Array.from(document.querySelectorAll(".lg-card"), card => {
        const title = card.querySelector(".lg-card-title"), style = getComputedStyle(card), text = document.createRange();
        text.selectNodeContents(title);
        return { end: title.getBoundingClientRect().right,
          innerEnd: card.getBoundingClientRect().right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight),
          icon: card.querySelector(".lg-card-icon svg").getBoundingClientRect().toJSON(),
          lines: Array.from(text.getClientRects(), r => r.toJSON()) };
      })`) as Promise<{ end: number; innerEnd: number; icon: object; lines: object[] }[]>;
    };
    for (const width of [360, 1024]) {
      await page.setViewportSize({ width, height: 800 });
      const before = await measure(withoutExtras(() => coverage("left")));
      const after = await measure(coverage("left"));
      expect(after).toHaveLength(2);
      expect(after[0]!.lines).toHaveLength(1);
      expect(after[1]!.lines.length).toBeGreaterThan(1);
      expect(before[0]!.end).toBeLessThan(before[0]!.innerEnd);
      for (const [i, label] of after.entries()) {
        expect(label.end).toBeCloseTo(label.innerEnd);
        expect(label.end).toBeCloseTo(after[0]!.end);
        expect(label.icon).toEqual(before[i]!.icon);
        expect(label.lines).toEqual(before[i]!.lines);
      }
      for (const [place, look] of [["top"], ["right"], ["left", centered], ["left", fixed], ["left", boxed]] as const) {
        expect(await measure(coverage(place, look))).toEqual(await measure(withoutExtras(() => coverage(place, look))));
      }
    }
  } finally { await browser.close(); }
}, 30_000);
