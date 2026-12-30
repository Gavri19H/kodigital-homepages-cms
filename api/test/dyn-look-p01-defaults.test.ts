// P01-DEFAULTS (S0-0125, S0-0160): what the panel shows for a part that stores nothing must be what the page draws.
// These settings showed the catalogue's default as picked, stored nothing when it was picked, and the page drew
// something else. Now the panel leaves the choice blank or names the unstored state (catalogue-defaults.ts SHOWN_WITH_NOTHING_STORED).
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { ABSENT_IS_DEFAULT, SHOWN_WITH_NOTHING_STORED } from "../src/admin/leadgen/inspector/catalogue-defaults";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());
ensureDynamicRegistered();

type Node = Record<string, any>;
const live = { live_line: { live_line_under: { title: "Your result", line: "Day 120 of 200" } } };
const number: Node = { type: "NumberInputQuestion", question_id: "q_number", internal_field: "weight", props: { label: "Weight", dyn: live } };
const date: Node = { type: "DateQuestion", question_id: "q_date", internal_field: "day", props: { label: "Day", dyn: live } };
const tick: Node = { type: "TwoButtonYesNo", question_id: "q_tick", internal_field: "terms", design_overrides: { size: { width: "m" } },
  props: { label: "I agree", dyn: { tick_box: { must_tick: true } } } };
const bars: Node = { type: "Visual", question_id: "q_bars", props: { kind: "bars", bars: { items: [25, 50].map(num => ({ label: "Bar", value: { num } })) }, fill: { show: "number" } } };
const line: Node = { type: "Spacer", question_id: "q_line", props: { variant: "line" } };
// The plan cards alone: the payment form stands on the next screen.
const plans: Node = { type: "Checkout", question_id: "q_plans", props: { mode: "full", source: { kind: "offer", offer_id: 1 }, products: ["plan_a", "plan_b"],
  show: { plans: true, summary: false, payment: false, guarantee: false } } };
const text = { type: "TextBlock", question_id: "q_text", props: { role: "body", text: "One" } };
const box = (show_as: object): Node => ({ type: "Stack", question_id: "q_box", props: { dyn: { show_as } }, children: [text, { ...text, question_id: "q_text2" }] });
const scratch: Node = { ...box({}), props: { dyn: { scratch: { cover: "brand_primary" } } } };

const button: Node = { type: "ContinueButton", question_id: "q_skip", props: { label: "Skip this question",
  dyn: { button_action: { do: "skip" }, button_look: { label_px: 18 } } } };

// [setting, explicit choice, stored as, the part, the visitor's line that draws nothing stored another way]. The
// line is named where a script draws it: the page's own markup is then the same with and without the value.
const ROWS: [id: string, option: string, stored: string, part: Node, code?: [file: string, line: string]][] = [
  ["part-button/style/width", "Fits the text", "fit", button],
  ["part-number/animation/when-the-live-line-appears", "Count up", "count_up", number,
    ["dynamic/l1/client/inputs-stepper.ts", 'const paint = appears === "count_up" ? countLiveLine(host, write) : write;']],
  ["part-number/style/live-line-look", "Banner", "banner", number,
    ["dynamic/l1/client/inputs-stepper.ts", 'host.setAttribute("data-l1-live-look", look);']],
  ["part-date/animation/when-the-live-line-appears", "Fade up", "fade_up", date,
    ["dynamic/l1/client/inputs-stepper.ts", 'if (appears === "fade_up" || appears === "slide_down") {']],
  ["part-tick-box/animation/when-the-answer-is-wrong", "Shake", "shake", tick],
  ["part-tick-box/animation/when-ticked", "Tick draws in", "tick_draws", tick],
  ["part-tick-box/style/alignment", "Left", "start", tick],
  ["part-bars-chart/style/bar-thickness", "Medium", "medium", bars,
    ["dynamic/r6-p10/client/bars.ts", "if (!opts.bar_thickness) return;"]],
  ["part-bars-chart/animation/bars-grow", "One after another", "one_by_one", bars,
    ["dynamic/r6-p10/client/bars.ts", "opts.bar_grow === undefined && opts.bar_seconds === undefined && opts.bar_gap === undefined)) return;"]],
  ["part-divider/style/line", "Thin", "thin", line],
  ["part-divider/style/line-width", "Full", "full", line],
  ["part-foldout/style/title-size", "Medium", "medium", box({ mode: "collapsible" })],
  ["part-slides/style/space-between-slides", "Small", "small", box({ mode: "slides" }),
    ["dynamic/l3/client/slides.ts", 'if (space || colour || options.transition === "across") {']],
  ["part-scratch/animation/gift-appears", "Pops", "pops", scratch, ["dynamic/l3/client/scratch.ts", "if (options.gift_appears) giftAppears(card);"]],
  ["part-beforeafter/style/shape", "Square", "square", { type: "ImageBlock", question_id: "q_ba", props: { logoMediaId: "a/left.webp", alt: "Before", dyn: { compare: { right: "a/right.webp" } } } },
    ["dynamic/l3/client/compare.ts", "} else if (options.shape) {"]],
  ["part-plan-stages/style/tabs-look", "Pills", "pills",
    { type: "PlanStages", question_id: "q_stages", props: { stages: ["Week 1", "Week 2"].map(tab => ({ tab, title: tab, text: "Start" })) } }],
  ["part-plan-cards/style/picked-plan", "Outline", "outline", plans,
    // Nothing stored follows the theme's own Selected plan.
    ["dynamic/l9/client/plans.ts", '(own ?? document.documentElement.getAttribute("data-l9-selected")) === "circle_left"']],
];

const bootstrap = JSON.parse(engine.inspectorBootstrapJson().replace(/\\u003c/g, "<")) as { bindings: Record<string, { path: string; absentOption?: string }> };
const pathOf = (id: string) => bootstrap.bindings[id]!.path;
function at(node: Node, path: string): unknown { return path.split(".").reduce<any>((o, key) => o?.[key], node); }
function written(node: Node, path: string, value: unknown): Node {
  const out = structuredClone(node), keys = path.split("."), leaf = keys.pop()!;
  let to = out;
  for (const key of keys) to = to[key] ??= {};
  to[leaf] = value;
  return out;
}
const page = (node: Node) => ({ html: renderComponent(node as never, getFunnelDesign("default")), data: JSON.stringify(toPublicComponent(node as never)) });
function open(node: Node, entry: string) {
  const document = miniDocument(engine.renderInspectorV2({ sectionPublicId: null, quoteId: null, live: false }, { entries: [entry] }));
  const inspector = runInNewContext(engine.inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: { addEventListener() {} } }) as {
    select(node: Node): void; collect(node: Node): { changed: boolean; record: Node };
  };
  inspector.select(node);
  const options = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!.querySelectorAll("[data-insp-option]");
  return { inspector,
    picked: (id: string) => options(id).filter(b => b.getAttribute("aria-pressed") === "true").map(b => b.getAttribute("data-insp-option")),
    value: (id: string) => String(document.querySelector(`[data-insp-control="${id}"]`)!.querySelector("[data-insp-input]")!.value ?? ""),
    type: (id: string, value: string) => {
      const input = document.querySelector(`[data-insp-control="${id}"]`)!.querySelector("[data-insp-input]")!;
      input.value = value;
      input.fire("input");
    },
    pick: (id: string, option: string) => options(id).find(b => b.getAttribute("data-insp-option") === option)!.click() };
}

it("the list and these cases name the same settings", () => {
  expect(Object.keys(SHOWN_WITH_NOTHING_STORED).sort()).toEqual(ROWS.map(row => row[0]).sort());
  expect(Object.keys(SHOWN_WITH_NOTHING_STORED).filter(id => ABSENT_IS_DEFAULT.has(id))).toEqual([]);
});

describe.each(ROWS)("%s: %s", (id, option, stored, part, code) => {
  it("the page draws the option another way than nothing stored", () => {
    const [nothing, chosen] = [page(part), page(written(part, pathOf(id), stored))];
    expect(validateSectionContent({ components: [written(part, pathOf(id), stored)] } as never).errors.filter(e => JSON.stringify(e).includes(pathOf(id).split(".").at(-1)!))).toEqual([]);
    if (!code) return expect(chosen.html).not.toBe(nothing.html);
    expect(chosen.data).not.toBe(nothing.data);
    expect(readFileSync("src/public/leadgen/" + code[0], "utf8")).toContain(code[1]);
  });
  it("nothing stored: the panel shows the unstored state, and an untouched part is not changed", () => {
    const panel = open(part, id.split("/")[0]!);
    expect(panel.picked(id)).toEqual(SHOWN_WITH_NOTHING_STORED[id] === undefined ? [] : [SHOWN_WITH_NOTHING_STORED[id]]);
    expect(panel.inspector.collect(part)).toMatchObject({ changed: false, record: part });
  });
  it("picked: it is stored, nothing else changes, and opened again it stands picked", () => {
    const panel = open(part, id.split("/")[0]!);
    panel.pick(id, option);
    const saved = JSON.parse(JSON.stringify(panel.inspector.collect(part))) as { changed: boolean; record: Node };
    expect(saved.changed).toBe(true);
    expect(at(saved.record, pathOf(id))).toBe(stored);
    expect(saved.record).toEqual(written(part, pathOf(id), stored));
    expect(open(saved.record, id.split("/")[0]!).picked(id)).toEqual([option]);
  });
});

it.each([["Fits the text", "fit"], ["Full width", "full"]])("Button: Design default clears only Width after %s", (option, stored) => {
  const id = "part-button/style/width", original = "Design default (up to 320 px when unpinned)";
  const panel = open(button, "part-button");
  expect(panel.picked(id)).toEqual([original]);
  panel.pick(id, option);
  const saved = JSON.parse(JSON.stringify(panel.inspector.collect(button))).record as Node;
  expect(saved).toEqual(written(button, "props.dyn.button_look.width", stored));
  const again = open(saved, "part-button");
  expect(again.picked(id)).toEqual([option]);
  again.pick(id, original);
  const back = JSON.parse(JSON.stringify(again.inspector.collect(saved)));
  expect(back).toEqual({ changed: true, record: button });
  expect(page(back.record)).toEqual(page(button));
  expect(open(back.record, "part-button").picked(id)).toEqual([original]);
});

// S0-0182 (b): the theme draws the old price until the part has its own (l9/client/style.ts, keys/r6-p13.ts), so the row says
// Theme, as Border and Label weight do.
describe("Plan cards: Old price", () => {
  const id = "part-plan-cards/style/old-price", entry = "part-plan-cards";
  it("nothing stored: Theme stands picked and the untouched part is not changed", () => {
    const panel = open(plans, entry);
    expect(panel.picked(id)).toEqual(["Theme"]);
    expect(panel.inspector.collect(plans)).toMatchObject({ changed: false, record: plans });
  });
  it.each([["Struck through", "strike"], ["Struck and muted", "strike_muted"], ["Struck in a colour", "strike_colour"]])("%s is stored, stands picked again, and Theme takes it away", (option, stored) => {
    const panel = open(plans, entry);
    panel.pick(id, option);
    expect(panel.picked(id)).toEqual([option]);
    const { record } = JSON.parse(JSON.stringify(panel.inspector.collect(plans))) as { record: Node };
    expect(record).toEqual(written(plans, "props.plan_cards_look.crossed", stored));
    expect(page(record).data).not.toBe(page(plans).data);
    const again = open(record, entry);
    expect(again.picked(id)).toEqual([option]);
    again.pick(id, "Theme");
    const back = JSON.parse(JSON.stringify(again.inspector.collect(record))).record as Node;
    expect(at(back, "props.plan_cards_look.crossed")).toBeUndefined();
    expect(page(back)).toEqual(page(plans));
  });
});

// Bars grow beside its two times: the page plays the bars one after another as soon as either is stored (bars.ts barTiming).
describe("Bars chart: Bars grow, with a time of its own beside it", () => {
  const id = "part-bars-chart/animation/bars-grow", entry = "part-bars-chart", base = pathOf(id).replace(/\.bar_grow$/, "");
  it("the page's rule reads as these cases do", () => {
    const code = readFileSync("src/public/leadgen/dynamic/r6-p10/client/bars.ts", "utf8");
    expect(code).toContain('const stride = opts.bar_grow === "together" ? 0 : each + (opts.bar_gap ?? 0.15);');
  });
  it.each([["bar_seconds", 2], ["bar_gap", 0], ["bar_gap", 0.5]])("%s %s stored: One after another stands picked, and opening changes nothing", (key, value) => {
    const part = written(bars, `${base}.${key}`, value), panel = open(part, entry);
    expect(panel.picked(id)).toEqual(["One after another"]);
    expect(panel.inspector.collect(part)).toMatchObject({ changed: false, record: part });
    expect(open(written(part, pathOf(id), "together"), entry).picked(id)).toEqual(["All together"]);
    panel.pick(id, "All together");
    expect(panel.picked(id)).toEqual(["All together"]);
    expect(at(JSON.parse(JSON.stringify(panel.inspector.collect(part))).record, pathOf(id))).toBe("together");
  });
  it("typed and emptied again: it follows, and a pick of one's own stays", () => {
    const seconds = "part-bars-chart/animation/each-bar-takes", panel = open(bars, entry);
    expect(panel.picked(id)).toEqual([]);
    panel.type(seconds, "2");
    expect(panel.picked(id)).toEqual(["One after another"]);
    expect(at(JSON.parse(JSON.stringify(panel.inspector.collect(bars))).record, pathOf(id))).toBeUndefined();
    panel.type(seconds, "");
    expect(panel.picked(id)).toEqual([]);
    panel.pick(id, "One after another");
    panel.type(seconds, "2");
    panel.type(seconds, "");
    expect(panel.picked(id)).toEqual(["One after another"]);
    expect(at(JSON.parse(JSON.stringify(panel.inspector.collect(bars))).record, pathOf(id))).toBe("one_by_one");
  });
  const seconds = "part-bars-chart/animation/each-bar-takes", gap = "part-bars-chart/animation/gap-between-bars";
  // [stored, what Each bar takes shows, what Gap between bars shows]: the page's own numbers only where it uses them.
  it.each([
    [{}, "", ""],
    [{ bar_seconds: 2 }, "2", "0.15"],
    [{ bar_gap: 0.5 }, "0.8", "0.5"],
    [{ bar_grow: "one_by_one" }, "0.8", "0.15"],
    [{ bar_grow: "together" }, "0.8", ""],
  ] as const)("%j stored: the two times show what the page uses, and opening changes nothing", (chart, takes, apart) => {
    const part = Object.entries(chart).reduce((node, [key, value]) => written(node, `${base}.${key}`, value), bars), panel = open(part, entry);
    expect([panel.value(seconds), panel.value(gap)]).toEqual([takes, apart]);
    expect(panel.inspector.collect(part)).toMatchObject({ changed: false, record: part });
  });
  it("the page's own number, typed, is stored; Bars grow, picked, brings the numbers in", () => {
    const panel = open(bars, entry);
    panel.type(seconds, "0.8");
    expect(panel.value(gap)).toBe("0.15");
    expect(JSON.parse(JSON.stringify(panel.inspector.collect(bars))).record).toEqual(written(bars, `${base}.bar_seconds`, 0.8));
    const other = open(bars, entry);
    other.pick(id, "All together");
    expect([other.value(seconds), other.value(gap)]).toEqual(["0.8", ""]);
    expect(JSON.parse(JSON.stringify(other.inspector.collect(bars))).record).toEqual(written(bars, pathOf(id), "together"));
  });
});
