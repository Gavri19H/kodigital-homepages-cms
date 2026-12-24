// C1 (S0, 24 December) · Three settings with a value of their own beside a look for the same thing: the setting's own value counts; without one the
// page draws the look as it did. The running value of a line chart, plan columns on desktop, how plans come in.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { close, dressed, goTo, html, opened, WIDTHS, type Obj } from "./helpers/p06-element";
import type { Check7Harness } from "./helpers/dyn-look-check7-pages";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { contentJsonWithOldLooks, nodesWithOldLooks } from "../src/public/leadgen/look/precedence";
import { validateLook, type Looks } from "../src/public/leadgen/look/shape";
import { partLookEdits, partReadBack, partWithoutEchoes, writePartEdits } from "../src/public/leadgen/look/write-through";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { miniDocument } from "./helpers/mini-dom";
import { Script } from "node:vm";
import { readFileSync } from "node:fs";
import { join } from "node:path";

ensureDynamicRegistered();
const ALL = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures/dyn-look-p05-allparts.json"), "utf8")) as { screens: { entry: string; section: { content_json: { components: any[] } } }[] };
const plans = (own: Obj, look?: Obj): Obj => ({ type: "Checkout", question_id: "q", props: { show: { plans: true, payment: false }, plan_cards_look: own }, ...look && { look: { answer_list: look } } });
const LEVELS = { part: (look: Obj): [Obj | undefined, Obj] => [look, {}], funnel: (look: Obj): [undefined, Obj] => [undefined, { funnel: { answer_list: look } }],
  theme: (look: Obj): [undefined, Obj] => [undefined, { saved: { answer_list: look } }] };
const drawn = (node: Obj, levels: Obj = {}): Obj => (nodesWithOldLooks([node], levels as { saved?: Looks; funnel?: Looks })[0] as any).look?.answer_list ?? {};

describe.each(Object.keys(LEVELS) as (keyof typeof LEVELS)[])("a look on the %s", level => {
  // Release 1's form, and today's.
  it.each([["side_side", { "place.layout@desktop": "stack" }, "row"], ["one_under_another", { "place.layout@desktop": "row" }, "stack"],
    ["one_under_another", { "place.layout": "stack", "place.layout@desktop": "row" }, "stack"], ["side_side", { "place.layout": "stack" }, "row"]])(
    "plan columns %s beside %j", (own, look, desktop) => {
      const [part, levels] = LEVELS[level](look), list = drawn(plans({ columns_desktop: own }, part), levels);
      // A funnel's or theme's look for every screen gives way to the part's own setting, as for every setting (precedence.ts liftOldFields).
      expect(list).toEqual({ ...(part ? look : "place.layout" in look && { "place.layout": "stack" }), "place.layout@desktop": desktop });
      expect(validateLook({ answer_list: list as never }, "part")).toEqual([]);
      // Without the part's own value: the look, as before.
      expect(drawn(plans({}, part), levels)).toEqual(part ?? {});
    });
  // "Different here" for phones, or for every screen, on any level: the setting speaks of the desktop alone.
  it.each([[{ "place.layout@phone": "row" }], ...(level === "part" ? [[{ "place.layout": "row" }]] : []), [{ "place.layout": "stack", "place.layout@phone": "row", "place.layout@desktop": "stack" }]] as [Obj][])("plan columns leave the phone to %j", look => {
    const [part, levels] = LEVELS[level](look);
    for (const own of ["side_side", "one_under_another"]) {
      const list = drawn(plans({ columns_desktop: own }, part), levels), at = (key: string) => list[key] ?? (look as Obj)[key];
      expect([at("place.layout"), at("place.layout@phone")], own).toEqual([(look as Obj)["place.layout"], (look as Obj)["place.layout@phone"]]);
      if ("place.layout" in look) expect(list["place.layout@desktop"]).toBe(own === "side_side" ? "row" : "stack");
      else expect(list, "a look for phones alone says nothing about the desktop").toEqual(part ?? {});
    }
  });
  it("with only one of the two stored the page gets the very same parts", () => {
    for (const look of [{ "place.layout@desktop": "row" }, { "motion.in.stagger_ms": 120 }]) {
      const [part, levels] = LEVELS[level](look), only = [plans({}, part)], set = [plans({ columns_desktop: "side_side", plans_in: "one_by_one" })];
      expect(nodesWithOldLooks(only, levels as never), "only the look").toBe(only);
      expect(nodesWithOldLooks(set, level === "part" ? {} : { [level === "theme" ? "saved" : "funnel"]: { answer_card: { "box.corners.all": 4 } } } as never), "only the setting").toBe(set);
    }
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

it.each([["row", "side_side", "one_under_another"], ["stack", "one_under_another", "side_side"]])("release 1's plan columns (%s alone) are shown, stay as stored, and can be changed and taken back", (look, own, other) => {
  const node = plans({}, { "place.layout@desktop": look, "place.gap": 8 }), stored = { components: [node] };
  const saved = (edit: (p: any) => void): any => { const view = structuredClone(partReadBack(stored)) as { components: any[] }; edit(view.components[0]);
    return (writePartEdits(partWithoutEchoes(stored, view), partLookEdits(stored, view, undefined, true)) as { components: any[] }).components[0]; };
  expect((partReadBack(stored) as { components: any[] }).components[0].props.plan_cards_look).toEqual({ columns_desktop: own });
  expect(saved(p => { p.props.name = "New"; }).look, "no conversion").toEqual(node.look);
  expect(saved(p => { p.props.plan_cards_look.columns_desktop = other; }).look.answer_list["place.layout@desktop"]).toBe(other === "side_side" ? "row" : undefined);
  expect(saved(p => { delete p.props.plan_cards_look.columns_desktop; }).look).toEqual({ answer_list: { "place.gap": 8 } });
});

it("today's two keys are read as the choice they are", () => {
  const read = (look: Obj) => (partReadBack({ components: [plans({}, look)] }) as { components: any[] }).components[0].props.plan_cards_look.columns_desktop;
  expect([read({ "place.layout": "stack" }), read({ "place.layout": "stack", "place.layout@desktop": "row" })]).toEqual(["one_under_another", "side_side"]);
});

describe("the running value of a line chart", () => {
  const TIMEOUT = 300_000;
  const sample = ALL.screens.find(screen => screen.entry === "part-line-chart")!.section.content_json.components[1]!;
  const chart = (px?: number, look?: number): Obj => ({ ...sample, question_id: "q_line", layout: undefined, props: { ...sample.props, dyn: { chart: { running_position: "below", line_draws: "instant", ...px && { running_px: px } } } },
    ...look && { look: { chart_label: { "text.size": look } } } });
  const CASES = { ownalone: chart(22), lookalone: chart(undefined, 40), both: chart(22, 40), neither: chart() };
  let h: Check7Harness;
  beforeAll(async () => { h = await dressed({}, {}, Object.entries(CASES).map(([name, node]) => ({ name, mode: "page" as const, components: [node] }))); }, TIMEOUT);
  afterAll(close, TIMEOUT);
  it.each(WIDTHS)("its own size counts beside a size for all words, %i", async width => {
    const sizes: Record<string, number[]> = {};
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
    expect(sizes.ownalone![0]).toBe(22);
    expect(sizes.both![0], "both stored").toBe(22);
    expect(sizes.lookalone![0], "only the look: as before").toBe(40);
    expect(sizes.both![1], "the chart's other words keep the look").toBe(sizes.lookalone![1]);
    expect(sizes.neither![0]).not.toBe(22);
  }, TIMEOUT);
});

it("the running value's field names the size the page draws until it has one of its own", () => {
  const node: any = { type: "Visual", question_id: "q", props: { kind: "line" }, look: { chart_label: { "text.size": 30 } } }, id = "part-line-chart/style/running-value-size";
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: ["part-line-chart"] })), window = {} as { __LG_INSPECTOR__: any };
  new Script(inspectorClientScript()).runInNewContext({ window, document, selectedNode: () => node });
  const ui = window.__LG_INSPECTOR__, field = () => document.querySelector(`[data-insp-control="${id}"]`)!, input = () => field().querySelector("[data-insp-input]")!;
  ui.populate("part-line-chart", node);
  expect([input().value, input().getAttribute("placeholder")]).toEqual(["", "30"]);
  expect(field().textContent).toContain("30 px now, the size of all words in this chart");
  expect(ui.collect(node).changed, "shown, not stored").toBe(false);
  input().value = "22"; input().fire("input"); input().fire("change");
  const own = ui.collect(node).record;
  expect([own.props.dyn.chart.running_px, own.look]).toEqual([22, node.look]);
  ui.populate("part-line-chart", own);
  expect([input().value, input().hasAttribute("placeholder")]).toEqual(["22", false]);
  expect(field().textContent).not.toContain("px now");
});
