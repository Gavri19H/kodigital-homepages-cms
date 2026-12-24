// C1 (S0, 24 December) · Three settings with a value of their own beside a look for the same thing: the setting's own value counts; without one the
// page draws the look as it did. The running value of a line chart, plan columns on desktop, how plans come in.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { close, dressed, goTo, html, opened, WIDTHS, type Obj } from "./helpers/p06-element";
import type { Check7Harness } from "./helpers/dyn-look-check7-pages";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { contentJsonWithOldLooks, nodesWithOldLooks } from "../src/public/leadgen/look/precedence";
import { validateLook, type Looks } from "../src/public/leadgen/look/shape";

ensureDynamicRegistered();
const plans = (own: Obj, look?: Obj): Obj => ({ type: "Checkout", question_id: "q", props: { show: { plans: true, payment: false }, plan_cards_look: own }, ...look && { look: { answer_list: look } } });
const LEVELS = { part: (look: Obj): [Obj | undefined, Obj] => [look, {}], funnel: (look: Obj): [undefined, Obj] => [undefined, { funnel: { answer_list: look } }],
  theme: (look: Obj): [undefined, Obj] => [undefined, { saved: { answer_list: look } }] };
const drawn = (node: Obj, levels: Obj = {}): Obj => (nodesWithOldLooks([node], levels as { saved?: Looks; funnel?: Looks })[0] as Obj).look?.answer_list ?? {};

describe.each(Object.keys(LEVELS) as (keyof typeof LEVELS)[])("a look on the %s", level => {
  // Release 1's form, and today's.
  it.each([["side_side", { "place.layout@desktop": "stack" }, "row"], ["one_under_another", { "place.layout@desktop": "row" }, "stack"],
    ["one_under_another", { "place.layout": "stack", "place.layout@desktop": "row" }, "stack"], ["side_side", { "place.layout": "stack" }, "row"]])(
    "plan columns %s beside %j", (own, look, desktop) => {
      const [part, levels] = LEVELS[level](look), list = drawn(plans({ columns_desktop: own }, part), levels);
      expect(list).toEqual({ "place.layout": "stack", "place.layout@desktop": desktop });
      expect(validateLook({ answer_list: list as never }, "part")).toEqual([]);
      // Without the part's own value: the look, as before.
      expect(drawn(plans({}, part), levels)).toEqual(part ?? {});
    });
  it.each(["together", "one_by_one"])("plans come in %s beside a wait between them", own => {
    const [part, levels] = LEVELS[level]({ "motion.in.stagger_ms": 120, "place.gap": 8 });
    expect(drawn(plans({ plans_in: own }, part), levels)).toEqual({ ...(part && { "place.gap": 8 }), "motion.in.stagger_ms": 0 });
    expect(drawn(plans({}, part), levels)).toEqual(part ?? {});
  });
});

it("nothing changes, not a byte, without the own value, without such a look, or on another part", () => {
  for (const node of [plans({ columns_desktop: "side_side", plans_in: "one_by_one" }), plans({}, { "place.layout": "stack" }), plans({ columns_desktop: "side_side" }, { "place.gap": 8 }),
    { ...plans({ columns_desktop: "side_side" }, { "place.layout@desktop": "stack" }), props: { mode: "one_tap", plan_cards_look: { columns_desktop: "side_side" } } }]) {
    const list = [node], text = JSON.stringify({ components: list });
    expect(nodesWithOldLooks(list, {})).toBe(list);
    expect(contentJsonWithOldLooks(text, {})).toBe(text);
  }
  const stored = JSON.stringify({ components: [plans({ columns_desktop: "side_side" }, { "place.layout@desktop": "stack" })] });
  expect(JSON.parse(contentJsonWithOldLooks(stored, {}) as string).components[0].look.answer_list["place.layout@desktop"]).toBe("row");
});

describe("the running value of a line chart", () => {
  const TIMEOUT = 300_000;
  const chart = (px?: number, look?: number): Obj => ({ type: "Visual", question_id: "q_line", props: { kind: "line", start: { num: 0 }, end: { num: 100 }, fill: { mode: "value", seconds: 0.3, show: "none" },
    line: { shape: "straight", points: 4, labels: "ends", travelling_dot: true, running_value: true }, dyn: { chart: { running_position: "below", line_draws: "instant", ...px && { running_px: px } } } },
    ...look && { look: { chart_label: { "text.size": look } } } });
  const CASES = { ownalone: chart(28), lookalone: chart(undefined, 40), both: chart(28, 40), neither: chart() };
  let h: Check7Harness;
  beforeAll(async () => { h = await dressed({}, {}, Object.entries(CASES).map(([name, node]) => ({ name, mode: "page" as const, components: [node] }))); }, TIMEOUT);
  afterAll(close, TIMEOUT);
  it.each(WIDTHS)("its own size counts beside a size for all words, %i", async width => {
    const sizes: Obj = {};
    for (const name of Object.keys(CASES)) {
      const page = await opened(await html(h, "page", name), width);
      try {
        const own = `[data-lg-section-id="${String(h.everyPart!.sections.find(s => s.section_name === name)!.public_id)}"]`;
        await goTo(page, own);
        await page.locator(`${own} [data-lg-dyn-line-running]`).first().waitFor({ state: "attached", timeout: 10_000 });
        sizes[name] = await page.evaluate(`(() => { const s = document.querySelector(${JSON.stringify(own)}), px = e => e && parseFloat(getComputedStyle(e).fontSize);
          return [px(s.querySelector("[data-lg-dyn-line-running]")), px([...s.querySelectorAll("svg text")][0] || s.querySelector(".lg-dyn-visual"))]; })()`);
      } finally { await page.close(); }
    }
    console.log(`running value ${width}: ${JSON.stringify(sizes)}`);
    expect(sizes.ownalone[0]).toBe(28);
    expect(sizes.both[0], "both stored").toBe(28);
    expect(sizes.lookalone[0], "only the look: as before").toBe(40);
    expect(sizes.both[1], "the chart's other words keep the look").toBe(sizes.lookalone[1]);
    expect(sizes.neither[0]).not.toBe(28);
  }, TIMEOUT);
});
