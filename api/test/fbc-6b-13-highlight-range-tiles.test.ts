import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { buildDynamicPacks } from "../scripts/build-leadgen-runtime";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import {
  parseSectionComponents, projectSectionComponents, type LeadgenPublicConfig, type PublicSectionComponent,
} from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { register } from "../src/public/leadgen/dynamic/highlight";
import * as l3 from "../src/public/leadgen/dynamic/l3";
import { countUpInTurn, countUpText, parseNumberTokens } from "../src/public/leadgen/dynamic/l3/client/count-up-core";
import type { CountUpOptions } from "../src/public/leadgen/dynamic/l3/options";
import { __resetDynamicRegistryForTests, dynComponents, packsFor } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, parseHtml, type MiniNode } from "./helpers/mini-dom";

const range = { number: { num: 150 }, number_mode: "range", number_to: { num: 300 } };
const rule = { when: "goal", op: "neq", value: "" };
const tiles = [
  { label: "Age", value: "{{v:age}}", spans: { age: { var: "answer:age" } } },
  { label: "Goal", value: "{{v:goal}}{{v:missing}}", spans: { goal: { var: "answer:goal" } }, icon: "⚖", rule },
];

function stat(props: Record<string, unknown>) {
  return { type: "BigNumber", question_id: "metabolism", props: { number: { num: 150 }, ...props } };
}

function section(node: ReturnType<typeof stat>) {
  return parseSectionComponents(JSON.stringify({ components: [node] }));
}

beforeEach(() => { register(); l3.register(); });
afterEach(__resetDynamicRegistryForTests);

it("round-trips a range, picked far endpoint, tiles and layout through the registered part", () => {
  const part = dynComponents().find(def => def.type === "BigNumber")!;
  const node = stat({ ...range, number_to: { var: "answer:goal", format: "whole" }, tiles_under_number: tiles,
    inside_tile: "label_above_value_icon" });
  expect(part.validate(node)).toEqual([]);
  expect(part.project(node)).toEqual({ props: node.props });
});

it("refuses a far endpoint without range mode and identifies the invalid tile value by row", () => {
  const part = dynComponents().find(def => def.type === "BigNumber")!;
  const node = stat({ number_to: { num: 300 }, tiles_under_number: [...tiles, { label: "Current", value: 70 }] });
  expect(part.validate(node)).toEqual(expect.arrayContaining([
    expect.objectContaining({ path: "number_to", message: expect.stringMatching(/range/i) }),
    expect.objectContaining({ path: "tiles_under_number[2].value", message: expect.stringMatching(/\S/) }),
  ]));
});

it("validates the endpoint, choices, row count, picked spans and show rules at their stored paths", () => {
  const part = dynComponents().find(def => def.type === "BigNumber")!;
  const row = { label: "Age", value: "{{v:age}}" };
  const invalid: [Record<string, unknown>, string][] = [
    [{ number_mode: "between" }, "number_mode"],
    [{ number_mode: "one", number_to: { num: 3 } }, "number_to"],
    [{ number_mode: "range", number_to: "150–300" }, "number_to"],
    [{ number_mode: "range", number_to: { num: 3, var: "answer:age" } }, "number_to"],
    [{ inside_tile: "beside" }, "inside_tile"],
    [{ tiles_under_number: [] }, "tiles_under_number"],
    [{ tiles_under_number: Array(7).fill(row) }, "tiles_under_number"],
    [{ tiles_under_number: [null] }, "tiles_under_number[0]"],
    [{ tiles_under_number: [{ ...row, label: null }] }, "tiles_under_number[0].label"],
    [{ tiles_under_number: [{ ...row, icon: {} }] }, "tiles_under_number[0].icon"],
    [{ tiles_under_number: [{ ...row, spans: { age: { var: "age" } } }] }, "tiles_under_number[0].spans.age.var"],
    [{ tiles_under_number: [{ ...row, spans: { age: { var: "answer:age", fallback: "Unpicked" } } }] },
      "tiles_under_number[0].spans.age.fallback"],
    [{ tiles_under_number: [{ ...row, rule: { conditions: [{ when: "age", op: "unknown" }] } }] }, "tiles_under_number[0].rule"],
  ];
  for (const [props, path] of invalid) {
    expect(part.validate(stat(props)), path).toContainEqual(expect.objectContaining({ path, message: expect.stringMatching(/\S/) }));
  }
  const six = stat({ tiles_under_number: Array(6).fill(row) });
  expect(part.validate(six)).toEqual([]);
  expect(part.project(six)).toEqual({ props: six.props });
  const calculation = stat({ tiles_under_number: [{ ...row, rule: { when: "dyn:l1:calc_goal", op: "gte", value: "2.5" } }] });
  expect(part.validate(calculation)).toEqual([]);
  expect(part.project(calculation)).toEqual({ props: calculation.props });
});

it("keeps the single-number bytes when the far end or tiles are absent", () => {
  const part = dynComponents().find(def => def.type === "BigNumber")!;
  const base = stat({ label: "Ages" });
  const render = (node: ReturnType<typeof stat>) => renderSectionComponents(section(node), getFunnelDesign());
  expect(JSON.stringify(part.project(base))).toBe(JSON.stringify({ props: base.props }));
  for (const setting of [{ number_mode: "one" }, { number_mode: "range" }, { inside_tile: "value_over_label" }]) {
    const node = stat({ ...base.props, ...setting });
    expect(part.project(node)).toEqual({ props: node.props });
    expect(render(node)).toBe(render(base));
    expect(render(node)).not.toContain("data-hl-tile-row");
  }
});

it("accepts a stored count-up through the section save validator and public projection", () => {
  const node = stat({ ...range, dyn: { count_up: { from: 10, seconds: 1 } } });
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(projectSectionComponents(section(node))[0]?.dyn?.count_up).toEqual({ on: true, from: 10, seconds: 1 });
  function firstPacks(part: ReturnType<typeof stat>) {
    const components = projectSectionComponents(section(part));
    return packsFor({ sections: [{ components }] } as LeadgenPublicConfig).first;
  }
  expect(firstPacks(node)).toEqual(expect.arrayContaining(["highlight", "l3"]));
  expect(firstPacks(stat(range))).not.toContain("l3");
});

it.each(["value_over_label", "label_above_value_icon"])("renders escaped tile content in %s order", layout => {
  const node = stat({ ...range, look: "number_and_tiles", inside_tile: layout,
    tiles_under_number: [{ label: "<b>Age</b>{{v:unknown}}", value: "<i>35</i>{{v:unknown}}{{v:BAD-ID}}", icon: "<em>★</em>" }] });
  const root = parseHtml(renderSectionComponents(section(node), getFunnelDesign()));
  const tile = root.querySelector(".lg-dyn-highlight [data-hl-tile-row] [data-hl-tile]");
  expect(tile?.querySelector("[data-hl-tile-label]")?.textContent).toBe("<b>Age</b>");
  expect(tile?.querySelector("[data-hl-tile-value]")?.textContent).toContain("<i>35</i>");
  expect(tile!.textContent).toContain("<em>★</em>");
  expect(tile!.textContent).not.toContain("{{");
  expect(tile!.querySelector("i, em")).toBeNull();
  expect(tile!.textContent.indexOf("<b>Age</b>") < tile!.textContent.indexOf("<i>35</i>"))
    .toBe(layout === "label_above_value_icon");
  if (layout === "label_above_value_icon") {
    expect(tile!.querySelector("[data-hl-tile-value]")!.parentNode?.textContent).toContain("<em>★</em>");
  }
  expect(root.querySelector("strong")?.textContent).toBe("150–300");
});

type ComponentHook = (component: PublicSectionComponent, host: MiniNode) => unknown;
interface PackHooks {
  boot?(engine: object): void;
  renderComponent?: ComponentHook;
  decorateComponent?: ComponentHook;
  screenEnter?(index: number, section: object, root: MiniNode): void;
  screenLeave?(index: number, section: object): void;
  answer?(key: string, value: unknown): void;
}

let packs: Awaited<ReturnType<typeof buildDynamicPacks>>;
beforeAll(async () => {
  packs = await buildDynamicPacks(fileURLToPath(new URL("../src/public/leadgen/dynamic", import.meta.url)));
});

function* textNodes(root: MiniNode): Generator<{ data: string }> {
  for (const child of root.childNodes) {
    if (child.nodeType === 3) yield { get data() { return child.text; }, set data(value) { child.text = value; } };
    else yield* textNodes(child);
  }
}

function mount(props: Record<string, unknown>, countUp?: CountUpOptions, reduced = false) {
  const node = stat({ ...props, ...(countUp && { dyn: { count_up: countUp } }) });
  const saved = section(node);
  const component = projectSectionComponents(saved)[0]!;
  const html = renderSectionComponents(saved, getFunnelDesign());
  const document = miniDocument(`<html><head></head><body><section>${html}</section></body></html>`);
  const screen = document.querySelector("section")!;
  const host = screen.querySelector('[data-lg-dyn="BigNumber"]')!;
  Object.assign(host, { dataset: {} });
  Object.assign(screen, { contains: (el: MiniNode) => screen.all().includes(el) });
  const screenConfig = { components: [component] };
  const answers: Record<string, unknown> = { age: 35 };
  const engine = { answers: () => answers, current: () => 0, sectionEl: () => screen, config: { sections: [screenConfig] } };
  const hooks: PackHooks[] = [];
  const frames = new Map<number, (now: number) => void>();
  let frameId = 0;
  const context = createContext({
    window: { addEventListener: document.addEventListener, __LG_DYN__: { register: (_lane: string, hook: PackHooks) => hooks.push(hook),
      vars: (ref: string) => answers[ref.slice("answer:".length)] } },
    document: { ...document, createTreeWalker(el: MiniNode) {
      const nodes = textNodes(el);
      return { nextNode: () => nodes.next().value ?? null };
    } },
    NodeFilter: { SHOW_TEXT: 4 }, matchMedia: () => ({ matches: reduced }),
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    requestAnimationFrame: (draw: (now: number) => void) => { frames.set(++frameId, draw); return frameId; },
    cancelAnimationFrame: (id: number) => frames.delete(id),
  });
  // The look pack can be loaded twice. A second load must also reuse the running number controller.
  for (const name of countUp ? ["highlight", "l3", "highlight"] : ["highlight"]) runInContext(packs[name]!.js, context);
  for (const hook of hooks) {
    hook.boot?.(engine);
    hook.renderComponent?.(component, host);
    if (component.dyn) hook.decorateComponent?.(component, host);
    hook.screenEnter?.(0, screenConfig, screen);
  }
  return {
    host,
    framesPending: () => frames.size,
    leave() { for (const hook of hooks) hook.screenLeave?.(0, screenConfig); },
    enter() { for (const hook of hooks) hook.screenEnter?.(0, screenConfig, screen); },
    frame(now: number) {
      const pending = [...frames.values()];
      frames.clear();
      for (const draw of pending) draw(now);
    },
    answer(key: string, value: unknown) {
      answers[key] = value;
      for (const hook of hooks) hook.answer?.(key, value);
    },
  };
}

it("counts only the headline number, preserving a caption containing digits at every frame", () => {
  const page = mount({
    before: "Q2/", after: "kg", label: "After age 35", small_line: "Study 2024",
    tiles_under_number: [{ label: "Goal 3", value: "42" }],
  }, { seconds: 1 });
  expect(page.framesPending()).toBe(1);
  const frames = [0, 500, 1000].map(now => {
    page.frame(now);
    expect(page.host.querySelector("figcaption div")!.textContent).toBe("After age 35");
    expect(page.host.querySelector("figcaption small")!.textContent).toBe("Study 2024");
    expect(page.host.querySelector("[data-hl-tile-label]")!.textContent).toBe("Goal 3");
    expect(page.host.querySelector("[data-hl-tile-value]")!.textContent).toBe("42");
    return page.host.querySelector("strong")!.textContent;
  });
  expect(frames).toEqual(["Q2/0kg", "Q2/113kg", "Q2/150kg"]);
  expect(page.framesPending()).toBe(0);
});

it("counts the two ends one after the other when several numbers are set to count in turn", () => {
  const page = mount(range, { from: 10, seconds: 1, in_turn: true });
  const frames = [0, 500, 1000].map(now => {
    page.frame(now);
    return page.host.querySelector("strong")!.textContent;
  });
  expect(frames).toEqual([0, 0.5, 1].map(progress => countUpInTurn(["150", "300"].map(original => ({ original, tokens: parseNumberTokens(original) })), 10, progress).join("–")));
  expect(frames).toEqual(["10–", "150–228", "150–300"]);
});

it("uses the in-turn setting within one picked value containing several numbers", () => {
  const page = mount({ number: { var: "answer:age" } }, { seconds: 1, in_turn: true });
  const text = "35 or 50";
  page.answer("age", text);
  const frames = [0, 500, 1000].map(now => {
    page.frame(now);
    return page.host.querySelector("strong")!.textContent;
  });
  expect(frames).toEqual([0, 0.5, 1].map(t => countUpInTurn([{ original: text, tokens: parseNumberTokens(text) }], 0, t)[0]));
});

it("cancels the count on exit, restarts on return, and respects reduced motion", () => {
  const page = mount(range, { seconds: 1 });
  page.frame(0);
  expect(page.host.querySelector("strong")!.textContent).toBe("0–0");
  page.leave();
  expect(page.framesPending()).toBe(0);
  expect(page.host.querySelector("strong")!.textContent).toBe("150–300");
  page.enter();
  page.frame(2000);
  expect(page.host.querySelector("strong")!.textContent).toBe("0–0");
  const still = mount(range, { seconds: 1 }, true);
  still.frame(0);
  expect(still.framesPending()).toBe(0);
  expect(still.host.querySelector("strong")!.textContent).toBe("150–300");
});

it("fills both picked endpoints and formatted tile spans without starting an unrequested count", () => {
  const fields = { number_mode: "range", number: { var: "answer:age", format: "dec1" }, number_to: { var: "answer:goal" },
    tiles_under_number: [{ label: "Current", value: "{{v:a}} / {{v:b}}", spans: {
      a: { var: "answer:age", format: "dec2" }, b: { var: "answer:age", format: "whole" },
    } }] };
  const page = mount(fields);
  page.answer("goal", "<i>75</i>");
  expect(page.host.querySelector("strong")!.textContent).toBe("35.0–<i>75</i>");
  expect(page.host.querySelector("strong i")).toBeNull();
  expect(page.host.querySelector("[data-hl-tile-value]")!.textContent).toBe("35.00 / 35");
  expect(page.framesPending()).toBe(0);
});

it("fills answer values and toggles just the ruled tile when the answer changes", () => {
  const page = mount({ ...range, look: "number_and_tiles", tiles_under_number: tiles });
  const row = page.host.querySelectorAll("[data-hl-tile]");
  expect(row).toHaveLength(2);
  expect(row[0]!.querySelector("[data-hl-tile-value]")!.textContent).toBe("35");
  expect(row.map(tile => tile.hidden)).toEqual([false, true]);
  page.answer("goal", "70 <kg>");
  expect(row.map(tile => tile.hidden)).toEqual([false, false]);
  expect(row[1]!.textContent).toContain("70 <kg>");
  expect(row[1]!.textContent).toContain("⚖");
  expect(row[1]!.querySelector("kg")).toBeNull();
  page.answer("goal", "");
  expect(row.map(tile => tile.hidden)).toEqual([false, true]);
  expect(page.host.querySelector("strong")!.textContent).toBe("150–300");
});

it("applies a composed part rule to its own tile, including picked fields and boolean answers", () => {
  const grouped = { match: "all", conditions: [
    { when: "answer:age", op: "range", from: 30, to: 40 },
    { match: "any", conditions: [{ when: "opted", op: "eq", value: "true" }, rule] },
  ] };
  const rows = [{ ...tiles[0]!, rule: grouped }, tiles[1]!];
  const node = stat({ tiles_under_number: rows });
  const part = dynComponents().find(def => def.type === "BigNumber")!;
  expect(part.validate(node)).toEqual([]);
  expect(part.project(node)).toEqual({ props: node.props });
  const page = mount(node.props);
  const visibility = () => page.host.querySelectorAll("[data-hl-tile]").map(tile => !tile.hidden);
  expect(visibility()).toEqual([false, false]);
  page.answer("opted", true);
  expect(visibility()).toEqual([true, false]);
  page.answer("age", 29);
  page.answer("goal", 75);
  expect(visibility()).toEqual([false, true]);
});
