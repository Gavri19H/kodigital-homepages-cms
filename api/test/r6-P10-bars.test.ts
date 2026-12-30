// The two parts are verbatim rows from F/prod-snapshot-3/leadgen_sections.json.
// Walk 33 has a nine-second loading bar, Walk 21 a stored five-word cycle.
import { Script } from "node:vm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-motion";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());

const bars = {
  type: "Visual", question_id: "q_mxdxbxtn_48sk", props: {
    kind: "bars", fill: { mode: "time", seconds: 9, show: "percent", messages: [
      "Analyzing your profile...", "Building your walking zones...", "Personalizing your milestones...", "Finalizing your plan...",
    ] },
    bars: { direction: "across", items: [{ value: { num: 100 }, label: "Building your plan" }], shares: false },
    title: "Building your plan",
  },
};
const cycle = {
  type: "Visual", question_id: "q_mxdx71i5_87sr", props: {
    kind: "cycle", fill: { mode: "value", seconds: 1, show: "none" },
    cycle: { nodes: [
      { lit: { never: true }, label: "Stress" }, { lit: { always: true }, label: "↑ Cortisol" },
      { lit: { always: true }, label: "Poor Sleep" }, { lit: { never: true }, label: "Cravings" },
      { lit: { never: true }, label: "Weight Gain" },
    ], reveal: "one_by_one" },
  },
};

type Part = { type: string; question_id: string; props: Record<string, unknown> };
type Panel = {
  select(record: Part): void;
  changes(): { path: string }[];
  collect(record: Part): { changed: boolean; record: Part };
};
function open(part: Part, id: string, context = { quoteId: null as number | null, sectionPublicId: null as string | null },
  fetcher?: (path: string) => Promise<Response>) {
  const entry = id.split("/")[0]!;
  const seed = context.sectionPublicId ? '<script id="lg-section-data" type="application/json">' +
    JSON.stringify({ public_id: context.sectionPublicId }) + '</script>' : "";
  const document = miniDocument(renderInspectorV2({ live: true, ...context }, { entries: [entry] }) + seed);
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: Panel };
  new Script(inspectorClientScript()).runInNewContext({ document, window, fetch: fetcher, selectedNode: () => part });
  const inspector = window.__LG_INSPECTOR__;
  inspector.select(part);
  const row = document.querySelector(`[data-insp-control="${id}"]`)!;
  const option = (label: string) => row.querySelectorAll("[data-insp-option]").find(el => el.getAttribute("data-insp-option") === label)!;
  return { document, row, inspector, option };
}
function valid(part: Part) {
  ensureDynamicRegistered();
  return validateSectionContent({ components: [part] }).errors;
}
function configured(part: Part, field: string, value: unknown): Part {
  return { ...part, props: { ...part.props, dyn: { chart: { [field]: value } } } };
}
function requested(part: Part) {
  ensureDynamicRegistered();
  const components = projectSectionComponents([part] as Parameters<typeof projectSectionComponents>[0]);
  return packsFor({ sections: [{ components }] } as Parameters<typeof packsFor>[0]).first;
}

const scalarCases = [
  { suffix: "animation/bars-grow", key: "bar_grow", initial: "one_by_one", shown: "One after another", pick: "All together", target: "together", bad: "sideways" },
  { suffix: "animation/each-bar-takes", key: "bar_seconds", initial: 0.65, shown: "0.65", pick: "1.2", target: 1.2, bad: 0 },
  { suffix: "animation/gap-between-bars", key: "bar_gap", initial: 0.25, shown: "0.25", pick: "0.5", target: 0.5, bad: -1 },
  { suffix: "content/show-at-most", key: "bar_max", initial: 4, shown: "4", pick: "7", target: 7, bad: 9 },
  { suffix: "content/show-at-least-fills-with-the-first-hidden-bars", key: "bar_min", initial: 2, shown: "2", pick: "3", target: 3, bad: 2.5 },
  { suffix: "style/bar-thickness", key: "bar_thickness", initial: "thick", shown: "Thick", pick: "Thin", target: "thin", bad: "huge" },
  { suffix: "style/lit-words", key: "lit_colour", initial: "success", shown: "success", pick: "brand_secondary", target: "brand_secondary", bad: "hotpink" },
] as const;

describe("Stored Walk bars and cycle", () => {
  it.each(scalarCases)("reads and edits only $key, validates its domain and loads chart effects only on demand", item => {
    const isCycle = item.key === "lit_colour";
    const id = (isCycle ? "part-cycle/" : "part-bars-chart/") + item.suffix;
    const original = structuredClone(isCycle ? cycle : bars);
    const saved = configured(original, item.key, item.initial);
    expect(spec.bindings[id]).toBeDefined();
    expect(spec.pendingReasons?.[id]).toBeUndefined();
    expect(PENDING_CONTROLS[id]).toBeUndefined();
    expect(valid(saved)).toEqual([]);
    expect(valid(configured(original, item.key, item.bad))).not.toEqual([]);
    expect(requested(original)).not.toContain("r6-p10");
    expect(requested(saved)).toContain("r6-p10");
    const bytes = JSON.stringify(saved);
    const { inspector, row, option } = open(saved, id);
    expect(inspector.changes()).toEqual([]);
    expect(inspector.collect(saved)).toEqual({ changed: false, record: saved });
    expect(JSON.stringify(saved)).toBe(bytes);
    if (item.key === "bar_grow" || item.key === "bar_thickness") {
      expect(option(item.shown).getAttribute("aria-pressed")).toBe("true");
      option(item.pick).click();
    } else {
      const input: MiniNode = row.querySelector("[data-insp-input]")!;
      expect(input.value).toBe(item.shown);
      input.value = item.pick;
      input.fire(isCycle ? "change" : "input");
    }
    expect(inspector.changes().map(change => change.path)).toEqual(["props.dyn.chart." + item.key]);
    expect(inspector.collect(saved).record).toEqual(configured(original, item.key, item.target));
    expect(valid(inspector.collect(saved).record)).toEqual([]);
    expect(original.props).not.toHaveProperty("dyn.chart");
  });

  it("reads the saved sort, keeps the source rows, and selects tap order independently of the answer", () => {
    const node: Part = { ...bars, props: { ...bars.props, bars: { ...bars.props.bars, sort: "biggest_first" } } };
    const id = "part-bars-chart/content/order";
    expect(spec.bindings[id]).toBeDefined();
    const { option, inspector } = open(node, id);
    expect(option("Biggest first").getAttribute("aria-pressed")).toBe("true");
    expect(inspector.collect(node)).toEqual({ changed: false, record: node });
    option("By tap order of an answer").click();
    const changed = inspector.collect(node).record;
    expect(changed).toEqual({ ...node, props: { ...bars.props, bars: { ...bars.props.bars, sort: "tap_order" } } });
    expect(valid(changed)).toEqual([]);
  });

  it.each([
    ["content/answer-whose-taps-set-the-order", "bar_answer", "answer:q_q_mxdxjicx_k7om", "ready:today"],
    ["style/colour", "bar_colour", "per_bar", "chartreuse"],
    ["style/first-last", "bar_ends", { first: "accent", last: "success" }, { first: "accent", last: "hotpink" }],
  ] as const)("opens %s without storing any chart defaults or changing the loaded value", (suffix, key, value, bad) => {
    const id = "part-bars-chart/" + suffix;
    expect(spec.bindings[id]?.kind).toBe("widget");
    expect(PENDING_CONTROLS[id]).toBeUndefined();
    expect(valid(configured(bars, key, bad))).not.toEqual([]);
    for (const node of [bars, configured(bars, key, value)]) {
      expect(valid(node)).toEqual([]);
      const bytes = JSON.stringify(node);
      const { row, inspector } = open(node, id);
      expect(row.textContent).not.toContain("Not available yet");
      expect(inspector.collect(node)).toEqual({ changed: false, record: node });
      expect(JSON.stringify(node)).toBe(bytes);
    }
  });

  it.each([null, 16])("fills the answer picker for the section (quote %s), keeps the stored choice and changes just the picked answer", async quoteId => {
    const node = configured(bars, "bar_answer", "answer:activity");
    const fetcher = vi.fn(async (path: string) => {
      if (path.endsWith("/usage")) return Response.json({ usage: { variants: [{ quote_id: 16 }, { quote_id: 17 }] } });
      const owner = path.endsWith("=17") ? "habits" : "activity";
      return Response.json({
        answers: [
          { id: "answer:" + owner, label: owner, multiChoice: true, choices: [{ value: owner, label: owner }] },
          { id: "answer:sleep", label: "Sleep", multiChoice: true, choices: [{ value: "short", label: "Short" }] },
          { id: "answer:age", label: "Age" },
        ], ready: [], settings: { calcs: [], timers: [] },
      });
    });
    const { row, inspector } = open(node, "part-bars-chart/content/answer-whose-taps-set-the-order",
      { quoteId, sectionPublicId: "lgs_walk_33" }, fetcher);
    await vi.waitFor(() => expect(row.querySelectorAll("option").some(option => option.value === "answer:sleep")).toBe(true));
    const select = row.querySelectorAll("select").find(el => el.querySelectorAll("option").some(o => o.value === "answer:activity"))!;
    const choices = select.querySelectorAll("option").map(option => option.value);
    expect(select.value).toBe("answer:activity");
    expect(choices).not.toContain("answer:age");
    if (quoteId === null) expect(choices).toContain("answer:habits");
    expect(inspector.collect(node)).toEqual({ changed: false, record: node });
    select.value = "answer:sleep";
    select.fire("change");
    expect(inspector.collect(node)).toEqual({ changed: true, record: configured(bars, "bar_answer", "answer:sleep") });
  });

  it("retains the second colour endpoint when the first is changed and saved", () => {
    const ends = { first: "accent", last: "error" };
    const node = configured(bars, "bar_ends", ends);
    const { row, inspector } = open(node, "part-bars-chart/style/first-last");
    const [first, last] = row.querySelectorAll("select");
    expect(first?.value).toBe("accent");
    expect(last?.value).toBe("error");
    expect(inspector.collect(node)).toEqual({ changed: false, record: node });
    first!.value = "success";
    first!.fire("change");
    expect(inspector.collect(node)).toEqual({ changed: true, record: configured(bars, "bar_ends", { ...ends, first: "success" }) });
  });

  it("stores only the selected colour mode, then saves a bar colour on its original row", () => {
    const node = configured(bars, "bar_colour", "one");
    const id = "part-bars-chart/style/colour";
    const { row, inspector } = open(node, id);
    const chips = row.querySelectorAll("button");
    expect(chips.find(button => button.textContent === "One colour")?.getAttribute("aria-pressed")).toBe("true");
    expect(inspector.collect(node)).toEqual({ changed: false, record: node });
    chips.find(button => button.textContent === "A colour per bar")!.click();
    const changed = inspector.collect(node).record;
    expect(changed).toEqual(configured(bars, "bar_colour", "per_bar"));
    const edit = open(changed, id);
    const first = edit.row.querySelector("select")!;
    first.value = "brand_secondary";
    first.fire("change");
    const result = edit.inspector.collect(changed).record;
    expect(result).toEqual({ ...changed, props: { ...changed.props,
      bars: { ...bars.props.bars, items: [{ ...bars.props.bars.items[0], colour: "brand_secondary" }] },
    } });
    expect(valid(result)).toEqual([]);
  });

  it("keeps pending per-row choices with each bar across an unsaved reorder", async () => {
    const first = { ...bars.props.bars.items[0]!, colour: "accent", tap_value: "plan" };
    const second = { label: "Energy", value: { num: 50 }, colour: "success", tap_value: "energy" };
    const group = { bar_answer: "answer:habits", bar_colour: "per_bar" };
    const node = { ...bars, props: { ...bars.props, dyn: { chart: group }, bars: { ...bars.props.bars, items: [first, second] } } };
    const answerId = "part-bars-chart/content/answer-whose-taps-set-the-order";
    const panel = open(node, answerId, { quoteId: 16, sectionPublicId: "lgs_walk_33" }, async () => Response.json({
      answers: [{ id: "answer:habits", label: "Habits", multiChoice: true, choices: [
        { value: "plan", label: "My plan" }, { value: "energy", label: "Energy" }, { value: "sleep", label: "Sleep" },
      ] }], ready: [], settings: { calcs: [], timers: [] },
    }));
    await vi.waitFor(() => expect(panel.row.querySelectorAll("option").some(o => o.value === "sleep")).toBe(true));
    const style = panel.document.querySelector('[data-insp-control="part-bars-chart/style/colour"]')!;
    const change = (input: MiniNode, next: string) => { input.value = next; input.fire("change"); };
    const rowPicker = (control: MiniNode, label: string) => control.querySelectorAll("select")
      .find(input => input.getAttribute("aria-label") === label)!;
    change(rowPicker(style, first.label), "error");
    change(rowPicker(panel.row, second.label), "sleep");
    panel.document.querySelector('[data-insp-control="part-bars-chart/content/bars-1-to-8"]')!
      .querySelector('[aria-label="Move item 2 up"]')!.click();
    expect(style.querySelectorAll("select").map(select => select.getAttribute("aria-label"))).toEqual([second.label, first.label]);
    expect(rowPicker(style, first.label).value).toBe("error");
    expect(rowPicker(panel.row, second.label).value).toBe("sleep");
    change(rowPicker(style, second.label), "brand_secondary");
    const result = panel.inspector.collect(node).record;
    expect(result).toEqual({ ...node, props: { ...node.props, bars: { ...node.props.bars, items: [
      { ...second, tap_value: "sleep", colour: "brand_secondary" }, { ...first, colour: "error" },
    ] } } });
    expect(valid(result)).toEqual([]);
  });

  it("rejects inverted limits and colour settings on the wrong Visual kind", () => {
    expect(valid({ ...bars, props: { ...bars.props, dyn: { chart: { bar_min: 4, bar_max: 2 } } } })).not.toEqual([]);
    expect(valid(configured(cycle, "bar_min", 2))).not.toEqual([]);
    expect(valid(configured(bars, "lit_colour", "accent"))).not.toEqual([]);
  });
});
