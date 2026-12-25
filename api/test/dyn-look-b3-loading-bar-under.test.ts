// Card 025: the loading bar as in the original. The words and the percent stand under their bar, and the percent is bold and dark beside lighter words.
// The original, 390 and 1280 alike: the bar ends at 146, the percent's line begins at 154 and the words' line at 155; words 13 px / 400 / #7A90AB from the
// bar's left end, percent 700 / #0F1F3D up to the bar's right end.
// Three settings of Loading steps, all absent = as today: props.bars.words "under", props.bars.percent "bold_dark" and props.bars.height_px, the bar's
// exact height (the original's is 8 px, the three steps are 4, 6 and 10), which wins over the step.
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { validateSectionContent, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { renderLoadingSteps } from "../src/public/leadgen/dynamic/loading-steps/render";
import { ROOT, WIDTHS, closePages, measure, part, type Drawing } from "./helpers/dyn-look-p05-draw";
import { PLACES } from "./helpers/dyn-look-check7-pages";
import { lookFixture } from "./helpers/dyn-look-places";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
type Row = {
  words: string; state: string; bar: { top: number; bottom: number; left: number; right: number };
  label: { top: number; bottom: number; left: number; line: number; middle: number }; percent: { top: number; bottom: number; right: number; middle: number } | null;
  css: { labelColour: string; labelWeight: string; labelSize: string; colour: string; weight: string; size: string; dark: string };
};
// Card 025's own words: "Different here", Chart label. The phone and the computer each have their own colour here.
const LIGHT = { "text.colour": "#7a90ab", "text.weight": 400, "text.size": 13 };
const WIDE = { ...LIGHT, "text.colour@desktop": "#8a9bb0", "text.weight@desktop": 500 };
const ONE = ["Putting the answers in order..."], TWO = ["Reading the answers", "Sorting the list"];
const LONG = ["🔍 Putting the answers in order and everything else that belongs to them, one line after the other, until all is done"];
const UNDER = { words: "under" }, DARK = { percent: "bold_dark" }, BOTH = { ...UNDER, ...DARK }, EXACT = { height_px: 8 }, NO_TICK = { tick: false };
// 60 seconds: still counting when it is read. 0.2 seconds: done.
const CASES: Record<string, { steps: string[]; bars?: Obj; look?: Obj; props?: Obj; done?: true }> = {
  "as today": { steps: ONE },
  "as today, light words": { steps: ONE, look: LIGHT },
  "as today, done": { steps: ONE, done: true },
  "as today, light words, done": { steps: ONE, look: LIGHT, done: true },
  "under": { steps: ONE, bars: UNDER },
  "under, several steps": { steps: TWO, bars: UNDER },
  "under, long words with an emoji": { steps: LONG, bars: UNDER },
  "under, thick and square": { steps: ONE, bars: { ...UNDER, thickness: "thick" }, props: { bar_ends: "square" } },
  "under, no percent": { steps: ONE, bars: UNDER, props: { fill: { show: "none" } } },
  "bold and dark": { steps: ONE, bars: DARK },
  "bold and dark, light words": { steps: ONE, bars: DARK, look: LIGHT },
  "bold and dark, several steps, light words": { steps: TWO, bars: DARK, look: WIDE },
  "bold and dark, Checklist, light words": { steps: ONE, bars: DARK, look: LIGHT, props: { look: "checklist" } },
  "bold and dark, Ring, light words": { steps: ONE, bars: DARK, look: LIGHT, props: { look: "ring" } },
  "bold and dark, done": { steps: ONE, bars: DARK, done: true },
  "card 025": { steps: ONE, bars: { ...BOTH, thickness: "thick" }, look: LIGHT },
  "card 025, own colours on the computer": { steps: ONE, bars: BOTH, look: WIDE },
  "card 025, done": { steps: ONE, bars: BOTH, look: LIGHT, done: true },
  "8 px": { steps: TWO, bars: EXACT },
  "8 px, under, wins over Thick": { steps: ONE, bars: { ...BOTH, ...EXACT, thickness: "thick" }, look: LIGHT },
  "as today, no tick, full": { steps: ONE, bars: NO_TICK, done: true },
  "bold and dark, no tick, full": { steps: ONE, bars: { ...DARK, ...NO_TICK }, done: true },
  // "100%" is wider than the four digits kept free for it: it must not stand out past the bar.
  "under, no tick, full": { steps: ONE, bars: { ...UNDER, ...NO_TICK }, done: true },
  "card 025, no tick, full": { steps: ONE, bars: { ...BOTH, ...NO_TICK }, look: LIGHT, done: true },
};
const NAMES = Object.keys(CASES), idOf = (name: string) => `q_bar_${NAMES.indexOf(name)}`;
function nodeOf(name: string): Obj {
  const { steps, bars, look, props, done } = CASES[name]!, node = part("part-loading-steps", NAMES.indexOf(name) + 1);
  return { ...node, id: idOf(name), question_id: idOf(name), ...(look && { look: { chart_label: look } }),
    props: { ...props, steps, fill: { curve: "steady", ...props?.fill, seconds: done ? 0.2 : 60 }, ...(bars && { bars }) } };
}

/** Per step: where its bar, its words and its percent stand, in pixels from the step's own corner, and how the words are drawn. */
async function rowsInPage({ roots }: { roots: string[]; props: string[] }): Promise<(Drawing | null)[]> {
  const w = globalThis as any, first = () => roots.map(root => Number(w.document.querySelector(root)?.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")));
  // Between 0 % and 1 % the script has not written its first percent yet. The canvas and the preview do not count: there this gives up.
  for (let i = 0; i < 40 && first().some(now => !now); i++) await new Promise(go => w.setTimeout(go, 50));
  return roots.map(root => {
    const own = w.document.querySelector(root);
    if (!own) return null;
    const list = own.closest("[data-lg-loading-steps]") ?? own.querySelector("[data-lg-loading-steps]"), out: string[][] = [];
    for (const row of list?.querySelectorAll('[role="progressbar"]') ?? []) {
      const at = row.getBoundingClientRect(), r = (n: number) => Math.round(n * 10) / 10;
      const text = (el: any) => { const range = w.document.createRange(); range.selectNodeContents(el); return range.getBoundingClientRect(); };
      const bar = row.querySelector("[data-lg-step-track]").getBoundingClientRect(), label = row.querySelector("[data-lg-step-label]"), status = row.querySelector("[data-lg-step-status]");
      const l = text(label), s = text(status), a = w.getComputedStyle(label), b = w.getComputedStyle(status), shown = status.textContent.trim(), now = Number(row.getAttribute("aria-valuenow"));
      out.push([JSON.stringify({
        words: label.textContent, state: shown === "✓" ? "done" : now > 0 && now < 100 ? "counting" : now === 0 ? "start" : "full",
        bar: { top: r(bar.top - at.top), bottom: r(bar.bottom - at.top), left: r(bar.left - at.left), right: r(bar.right - at.left) },
        label: { top: r(l.top - at.top), bottom: r(l.bottom - at.top), left: r(l.left - at.left), line: r(label.getBoundingClientRect().top - at.top), middle: r((l.top + l.bottom) / 2 - at.top) },
        percent: shown ? { top: r(s.top - at.top), bottom: r(s.bottom - at.top), right: r(s.right - at.left), middle: r((s.top + s.bottom) / 2 - at.top) } : null,
        css: { labelColour: a.color, labelWeight: a.fontWeight, labelSize: a.fontSize, colour: b.color, weight: b.fontWeight, size: b.fontSize, dark: w.getComputedStyle(list).color },
      })]);
    }
    return { rows: out };
  });
}

let drawn: Record<string, (Drawing | null)[]> = {};
const rows = (where: string, name: string): Row[] => {
  const found = drawn[where]?.[NAMES.indexOf(name)]?.["rows"] ?? [];
  expect(found.length, `${name}: steps drawn at ${where}`).toBe(CASES[name]!.steps.length);
  return found.map(([json]) => JSON.parse(json!));
};
const WHERE = PLACES.flatMap(place => WIDTHS.map(width => `${place} ${width}`));
const near = (a: number, b: number, by: number, what: string) => expect(Math.abs(a - b), `${what}: ${a}, wanted ${b}`).toBeLessThanOrEqual(by);

describe.skipIf(!hasSqlite)("drawn", () => {
  beforeAll(async () => {
    ensureDynamicRegistered();
    drawn = await measure(NAMES.map(name => ROOT(idOf(name))), lookFixture({ parts: NAMES.map(nodeOf) }), rowsInPage as never);
  }, 180_000);
  afterAll(closePages);

  describe.each(WHERE)("%s", where => {
    const under = NAMES.filter(name => CASES[name]!.bars?.words === "under"), dark = NAMES.filter(name => CASES[name]!.bars?.percent === "bold_dark" && !CASES[name]!.done);
    it("the reader sees today's bar: words and percent above it, in one colour", () => {
      const [row] = rows(where, "as today");
      expect(row!.label.bottom).toBeLessThanOrEqual(row!.bar.top + 1);
      expect(row!.percent!.bottom).toBeLessThanOrEqual(row!.bar.top + 1);
      expect(row!.css.colour).toBe(row!.css.labelColour);
    });
    it.each(under)("%s: the bar first, then the words from its left end and the percent up to its right end", name => {
      for (const row of rows(where, name)) {
        expect(row.label.top, "the words begin under the bar").toBeGreaterThanOrEqual(row.bar.bottom);
        if (!LONG.includes(CASES[name]!.steps[0]!)) near(row.label.left, row.bar.left, 1, "words, left end");
        if (CASES[name]!.props?.fill?.show === "none") expect(row.percent).toBeNull();
        else {
          expect(row.percent!.top, "the percent begins under the bar").toBeGreaterThanOrEqual(row.bar.bottom);
          near(row.percent!.right, row.bar.right, 1, "percent, right end");
        }
        near(row.bar.top, 0, 0.5, "no empty line stays above the bar");
      }
    });
    it.each(dark)("%s: the percent is bold and has the page's text colour, the words keep theirs", name => {
      const { look } = CASES[name]!, wide = where.endsWith("1280") && look === WIDE;
      for (const row of rows(where, name)) {
        expect(row.css.weight).toBe("700");
        expect(row.css.colour).toBe(row.css.dark);
        if (!look) continue;
        expect([row.css.labelColour, row.css.labelWeight, row.css.labelSize]).toEqual([wide ? "rgb(138, 155, 176)" : "rgb(122, 144, 171)", wide ? "500" : "400", "13px"]);
        expect(row.css.size, "the size stays the words' own").toBe("13px");
      }
    });
    it("card 025: the words' line begins 8 to 9 px under the bar, as in the original, and the percent stands on it", () => {
      const [row] = rows(where, "card 025");
      near(row!.label.line - row!.bar.bottom, 8.5, 1, "space between the bar and the words' line");
      near(row!.percent!.middle, row!.label.middle, 1.5, "percent beside the words");
    });
    if (/^(page|play) /.test(where)) it.each([["bold and dark, done", "as today, done"], ["card 025, done", "as today, light words, done"]])("%s: the tick is drawn as without the setting", (name, without) => {
      const [row] = rows(where, name), [today] = rows(where, without);
      expect([row!.state, row!.css.colour, row!.css.weight]).toEqual(["done", today!.css.colour, today!.css.weight]);
    });
    it.each(NAMES.filter(name => CASES[name]!.bars?.height_px))("%s: the bar is 8 px high", name => {
      for (const row of rows(where, name)) {
        near(row.bar.bottom - row.bar.top, 8, 0.1, "height of the bar");
        if (CASES[name]!.bars!.words !== "under") expect(row.label.bottom, "the words stay above the bar").toBeLessThanOrEqual(row.bar.top + 1);
        else near(row.label.line - row.bar.bottom, 8.5, 1, "space between the bar and the words' line");
      }
    });
    if (/^(page|play) /.test(where)) it("a full bar without the tick: 100% stays bold and dark with the setting, and is green without it, as today", () => {
      const [today] = rows(where, "as today, no tick, full"), [tick] = rows(where, "as today, done");
      expect([today!.state, today!.css.colour]).toEqual(["full", tick!.css.colour]);
      expect(today!.css.colour).not.toBe(today!.css.dark);
      for (const name of ["bold and dark, no tick, full", "card 025, no tick, full"]) {
        const [{ state, css }] = rows(where, name) as [Row];
        expect([state, css.colour, css.weight], name).toEqual(["full", css.dark, "700"]);
        if (CASES[name]!.look) expect([css.labelColour, css.labelWeight], "the words keep theirs").toEqual(["rgb(122, 144, 171)", "400"]);
      }
    });
    if (/^(page|play) /.test(where)) it("the visitor's script was counting, or done, when this was read", () => {
      for (const name of NAMES) expect(rows(where, name)[0]!.state, name).toBe(!CASES[name]!.done ? "counting" : CASES[name]!.bars?.tick === false ? "full" : "done");
    });
  });
});

describe("stored", () => {
  const issues = (bars: Obj) => { ensureDynamicRegistered(); const content = { components: [{ type: "LoadingSteps", id: "q_bar", question_id: "q_bar", props: { steps: ONE, bars } }] } as unknown as LeadgenSectionContent;
    return JSON.stringify(validateSectionContent(content)); };
  it.each([UNDER, DARK, BOTH, { ...BOTH, thickness: "thick", tick: false }, EXACT, { height_px: 1 }, { ...BOTH, height_px: 40 }])("%j is accepted and reaches the visitor's page", bars => {
    expect(issues(bars)).not.toMatch(/props\.bars/);
    expect((toPublicComponent({ type: "LoadingSteps", id: "q_bar", question_id: "q_bar", props: { steps: ONE, bars } } as never) as Obj).props.bars).toEqual(bars);
  });
  it.each([["words", "over"], ["words", ""], ["words", 1], ["percent", "bold"], ["percent", true], ["percent", null],
    ["height_px", 0], ["height_px", 41], ["height_px", 7.5], ["height_px", -8], ["height_px", "8"], ["height_px", null]])("%s = %j is refused by name", (key, value) => {
    expect(issues({ [key]: value })).toContain(`props.bars.${key}`);
  });
});

describe("without the settings", () => {
  const PLAIN: Record<string, [Obj, string]> = {
    "one step": [{ steps: ONE }, "eb891d5beab5def8"], "two steps, thick, square, two colours": [{ steps: TWO, bars: { thickness: "thick", order: "together" }, bar_ends: "square", bar_end_colour: "accent" }, "8626fd22cee9d840"],
    "hidden until their turn, no percent": [{ steps: TWO, steps_not_started: "hidden_until_their_turn", fill: { show: "none", messages: ["Almost there"] } }, "4d087d22317d24b8"],
    "Checklist": [{ steps: LONG, look: "checklist", label_size: "small" }, "dacbe6d4949138a9"], "Ring": [{ steps: TWO, look: "ring", align: "center", bars: { thickness: "thin", tick: false } }, "49bba61a251cb404"],
  };
  it.each(Object.keys(PLAIN))("%s: the drawn text is letter for letter the one of 4f2c8f33", name => {
    const [props, hash] = PLAIN[name]!;
    expect(createHash("sha256").update(renderLoadingSteps(props)).digest("hex").slice(0, 16)).toBe(hash);
  });
  it.each(["checklist", "ring"] as const)("an exact height changes nothing in %s, which has no bar", look => {
    for (const thickness of [undefined, "thin", "thick"]) expect(renderLoadingSteps({ steps: TWO, look, bars: { thickness, ...EXACT } as never })).toBe(renderLoadingSteps({ steps: TWO, look, bars: { thickness } as never }));
  });
  it.each(["checklist", "ring"] as const)("Under the bar changes nothing in %s, which has no bar", look => {
    expect(renderLoadingSteps({ steps: TWO, look, bars: UNDER as never })).toBe(renderLoadingSteps({ steps: TWO, look }));
  });
});
