// Run the real projected Visual and the browser packs built from this checkout.
// The starting bars part is Walk 27, q_mxdxj7gw_dbq6, from prod-snapshot-3.
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { buildSync } from "esbuild";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());
beforeAll(ensureDynamicRegistered);
const packs = new Map<string, string>();
function packScript(name: string): string {
  let script = packs.get(name);
  if (script !== undefined) return script;
  const root = new URL("../src/public/leadgen/dynamic/", import.meta.url);
  let path = fileURLToPath(new URL(name + "/client/pack.ts", root));
  if (!existsSync(path)) {
    const separator = name.indexOf("-");
    path = fileURLToPath(new URL(name.slice(0, separator) + "/client/pack-" + name.slice(separator + 1) + ".ts", root));
  }
  script = buildSync({ entryPoints: [path], bundle: true, format: "iife", target: "es2019", platform: "browser",
    define: { __LG_DYN__: "true" }, minify: true, charset: "ascii", write: false }).outputFiles[0]!.text;
  packs.set(name, script);
  return script;
}

const walk = {
  type: "Visual", question_id: "q_mxdxj7gw_dbq6",
  props: { kind: "bars", fill: { mode: "value", seconds: 1, show: "none" },
    bars: { direction: "across", items: [{ value: { num: 25 }, label: "" }], shares: false } },
};
const walkCycle = {
  type: "Visual", question_id: "q_mxdx71i5_87sr", props: {
    kind: "cycle", fill: { mode: "value", seconds: 1, show: "none" },
    cycle: { nodes: [{ lit: { never: true }, label: "Stress" }, { lit: { always: true }, label: "↑ Cortisol" },
      { lit: { always: true }, label: "Poor Sleep" }, { lit: { never: true }, label: "Cravings" },
      { lit: { never: true }, label: "Weight Gain" }], reveal: "one_by_one" },
  },
};
const items = [
  { value: { num: 25 }, label: "Sleep", tap_value: "sleep", colour: "accent" },
  { value: { num: 50 }, label: "Energy", tap_value: "energy", colour: "success" },
  { value: { num: 75 }, label: "Walking", tap_value: "walking", colour: "brand_secondary" },
];
type Part = { type: string; question_id: string; props: Record<string, unknown> };
function chart(settings: Record<string, unknown>, props: Record<string, unknown> = {}): Part {
  return { ...walk, props: { ...walk.props, bars: { ...walk.props.bars, items }, dyn: { chart: settings }, ...props } };
}
interface Hooks {
  boot?(api: unknown): void;
  renderComponent?(comp: unknown, host: MiniNode): boolean;
  screenEnter?(index: number, section: object, el: MiniNode): void;
  answer?(key: string, value: unknown): void;
}
function render(node: Part, taps: string[] = []) {
  const document = miniDocument('<html><section data-lg-section-id="local"><div data-lg-dyn="Visual" data-lg-dyn-id="chart"></div></section></html>');
  const screen = document.querySelector("section")!;
  const host = screen.querySelector("div")!;
  host.innerHTML = visualDef.renderServer!(node);
  const computed = (el: MiniNode) => ({ getPropertyValue: (key: string) => el.style[key] ?? "" });
  Object.assign(host.querySelector(".lg-dyn-visual")!.style, computed(host));
  Object.assign(document, { createElementNS: (_ns: string, tag: string) => document.createElement(tag) });
  Object.assign(host, { dispatchEvent: vi.fn() });
  const hooks = new Map<string, Hooks>();
  const answers = { habits: taps };
  const runtime = {
    register: (name: string, methods: Hooks) => hooks.set(name, methods),
    emit: vi.fn(), vars: (key: string) => key === "answer:habits" ? answers.habits : undefined,
  };
  let tick: ((time: number) => void) | undefined;
  const context = createContext({
    document, window: { __LG_DYN__: runtime }, CustomEvent, getComputedStyle: computed, matchMedia: () => ({ matches: false }),
    performance: { now: () => 0 }, setTimeout, clearTimeout, cancelAnimationFrame: () => {},
    requestAnimationFrame: (callback: (time: number) => void) => { tick = callback; return 1; },
  });
  const components = projectSectionComponents([node] as Parameters<typeof projectSectionComponents>[0]);
  const section = { section_public_id: "local", components };
  const config = { sections: [section] };
  for (const name of packsFor(config as Parameters<typeof packsFor>[0]).first) {
    runInContext(packScript(name), context);
  }
  const component = { ...components[0], dyn_id: "chart" };
  const projected = components[0] as { dyn?: { chart?: unknown } };
  const visual = hooks.get(projected.dyn?.chart ? "r6-p10" : "l6")!;
  visual.boot!({ config, answers: () => answers });
  visual.renderComponent!(component, host);
  visual.screenEnter!(0, section, screen);
  return {
    host, frame(time: number) { expect(tick).toBeTypeOf("function"); tick!(time); },
    rows() {
      return host.querySelector("[data-lg-dyn-bars]")!.children.map(item => {
        const [name, track] = item.children;
        return { label: name!.textContent, track: track!, fill: track!.children[0]! };
      });
    },
    answer(selected: string[]) { answers.habits = selected; visual.answer!("habits", selected); },
  };
}

it("changes the visible bars with tap order and min/max, retaining colours on reordered rows", () => {
  const page = render(chart({ bar_answer: "answer:habits", bar_min: 2, bar_max: 2, bar_colour: "per_bar" }, {
    bars: { ...walk.props.bars, items, sort: "tap_order" },
  }), ["walking"]);
  page.frame(1000);
  expect(page.rows().map(row => row.label)).toEqual(["Walking", "Sleep"]);
  expect(page.rows().map(row => row.fill.style.backgroundColor)).toEqual([
    expect.stringContaining("--lg-dyn-role-brand_secondary"), expect.stringContaining("--lg-dyn-role-accent"),
  ]);
  page.answer(["energy", "walking", "sleep"]);
  expect(page.rows().map(row => row.label)).toEqual(["Energy", "Walking"]);
});

it("clips the biggest matching rows before drawing, fills shortages from the first hidden rows, and computes shares on those shown", () => {
  const ranked = items.map((item, i) => i === 1 ? item : {
    ...item, conditional: { when: "habits", op: "in", values: ["unused"] },
  });
  const page = render(chart({ bar_min: 2, bar_max: 2 }, {
    bars: { ...walk.props.bars, items: ranked, sort: "biggest_first", shares: true },
  }));
  page.frame(1000);
  expect(page.rows().map(row => row.label)).toEqual(["Energy", "Sleep"]);
  expect(page.rows().map(row => parseFloat(row.fill.style.width!))).toEqual([expect.closeTo(200 / 3), expect.closeTo(100 / 3)]);
});

it("draws the selected role endpoints by displayed position, supports one colour and applies track thickness", () => {
  const page = render(chart({ bar_colour: "position", bar_ends: { first: "error", last: "success" }, bar_thickness: "thick" }));
  const fills = page.rows().map(row => row.fill.style.backgroundColor);
  expect(fills[0]).toContain("--lg-dyn-role-error");
  expect(fills[1]).toContain("color-mix(");
  expect(fills[2]).toContain("--lg-dyn-role-success");
  expect(page.rows()[0]!.track.style.height).toBe("16px");
  const one = render(chart({ bar_colour: "one", bar_ends: { first: "accent", last: "success" }, bar_thickness: "thin" }));
  expect(one.rows().every(row => row.fill.style.backgroundColor?.includes("--lg-dyn-role-accent"))).toBe(true);
  expect(one.rows()[0]!.track.style.height).toBe("4px");
  const vertical = render(chart({ bar_thickness: "thin" }, {
    bars: { ...walk.props.bars, items, direction: "up", value_position: "inside_bar" },
    fill: { ...walk.props.fill, show: "percent" },
  }));
  const track = vertical.host.querySelector('[data-lg-dyn-bar-position="inside_bar"]')!.parentNode!;
  expect(track.style.width).toContain("4px");
  expect(track.style.minWidth).toBe("0");
});

it("preserves the theme's automatic single-bar colour until a row colour or endpoint is picked", () => {
  const legacy = render(walk).rows()[0]!.fill.style.backgroundColor;
  const setting = (chart: object) => ({ ...walk, props: { ...walk.props, dyn: { chart } } });
  expect(render(setting({ bar_colour: "per_bar" })).rows()[0]!.fill.style.backgroundColor).toBe(legacy);
  expect(render(setting({ bar_colour: "per_bar", bar_ends: { first: "accent" } })).rows()[0]!.fill.style.backgroundColor)
    .toContain("--lg-dyn-role-accent");
});

it("uses per-bar seconds and gap, including the last complete frame and the stored start value", () => {
  const page = render(chart({ bar_grow: "one_by_one", bar_seconds: 1, bar_gap: 0.5 }, {
    max: { num: 100 }, start: { num: 10 },
  }));
  const widths = () => page.rows().map(row => parseFloat(row.fill.style.width!));
  expect(widths()).toEqual([10, 10, 10]);
  page.frame(500);
  expect(widths()).toEqual([17.5, 10, 10]);
  page.frame(1250);
  expect(widths()).toEqual([25, 10, 10]);
  page.frame(2000);
  expect(widths()).toEqual([25, 30, 10]);
  page.frame(4000);
  expect(widths()).toEqual([25, 50, 75]);
});

it("starts every bar together when selected, independent of the saved stagger gap", () => {
  const page = render(chart({ bar_grow: "together", bar_seconds: 2, bar_gap: 0.5 }, { max: { num: 100 } }));
  page.frame(1000);
  expect(page.rows().map(row => parseFloat(row.fill.style.width!))).toEqual([12.5, 25, 37.5]);
  page.frame(2000);
  expect(page.rows().map(row => parseFloat(row.fill.style.width!))).toEqual([25, 50, 75]);
});

it("changes the lit words' role without recolouring unmatched words or cycle lines", () => {
  const page = render({ ...walkCycle, props: { ...walkCycle.props, dyn: { chart: { lit_colour: "success" } } } });
  page.frame(1000);
  const word = (text: string) => page.host.querySelectorAll("span").find(node => node.textContent === text)!;
  expect(word("↑ Cortisol").style.borderColor).toContain("--lg-dyn-role-success");
  expect(word("Stress").style.borderColor).not.toContain("--lg-dyn-role-success");
  expect(page.host.querySelector("path")!.getAttribute("stroke")).not.toContain("--lg-dyn-role-success");
});
