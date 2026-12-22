import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, projectVisualProps, validateVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const items = [62, 37, 5].map((num, index) => ({ label: String(index + 1), value: { num } }));
const zones = [
  { upto: 40, label: "Low", tone: "good" }, { upto: 70, label: "Mid", tone: "mid" }, { upto: 100, label: "High", tone: "bad" },
];
const segments = { count: 10, gap_px: 3, corner_px: 2 };
const blocks = { count: 8, gap_px: 3, corner_px: 6 };
const palette = { track: "#dce3eb", good: "#2d814b", mid: "#bd851e", bad: "#aa3423", line: "#2860ad" };

function bars(extra: Record<string, unknown> = {}) {
  return { ...defaultVisualProps("bars"), max: { num: 100 }, bars: { direction: "across", shares: false, items, ...extra } };
}

function scale(extra: Record<string, unknown> = {}) {
  return { ...defaultVisualProps("scale"), start: { num: 30 }, scale: { zones, you_label: "You", ...extra } };
}

const visuals = [
  { kind: "bars", props: bars, mode: { look: "segments" }, key: "segments", selector: "[data-lg-dyn-bar-seg]" },
  { kind: "scale", props: scale, mode: { track: "blocks" }, key: "blocks", selector: "[data-lg-dyn-scale-block]" },
] as const;

type Hooks = {
  renderComponent(component: object, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
};
const doc = miniDocument("<html><body></body></html>");
const runtime = { vars: vi.fn(), emit: vi.fn() };
let visualHooks: (runtime: object) => Hooks;
const computed = (node: MiniNode) => ({ getPropertyValue: (key: string) => node.style[key] ?? "" });

beforeAll(async () => {
  for (const [key, value] of Object.entries(palette)) doc.documentElement.style[`--lg-dyn-visuals-${key}`] = value;
  vi.stubGlobal("window", { __LG_DYN__: runtime });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("getComputedStyle", computed);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("performance", { now: () => 0 });
  // Load the current drawer registrations and hooks without pulling DOM types into the Worker project.
  const client = "../src/public/leadgen/dynamic/l6/client/";
  for (const source of ["pack-text", "bars", "scale"]) await vi.importActual(client + source);
  ({ visualHooks } = await vi.importActual<{ visualHooks: typeof visualHooks }>(client + "core"));
});
afterAll(() => vi.unstubAllGlobals());

function draw(stored: unknown, ms = 1000) {
  let frame!: (ms: number) => void;
  vi.stubGlobal("requestAnimationFrame", (callback: typeof frame) => { frame = callback; return 1; });
  const props = projectVisualProps(stored);
  const screen = doc.createElement("section");
  screen.innerHTML = `<div data-lg-dyn="Visual" data-lg-dyn-id="v">${visualDef.renderServer!({ props })}</div>`;
  const host = screen.children[0]!;
  Object.assign(host, { dispatchEvent: () => true });
  const root = host.querySelector(".lg-dyn-visual")!;
  Object.defineProperty(root.style, "getPropertyValue", { value: computed(root).getPropertyValue });
  const hooks = visualHooks(runtime);
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "v", props }, host)).toBe(true);
  hooks.screenEnter(0, { section_public_id: "s" }, screen);
  frame(ms);
  return host;
}

it("round-trips both segment settings and draws the inclusive bounds", () => {
  for (const { kind, props, mode, key, selector } of visuals) {
    for (const settings of [
      { count: 2, gap_px: 0, corner_px: 0 }, { count: 20, gap_px: 24, corner_px: 24 }, { count: 7, gap_px: 1.5, corner_px: 2.5 },
    ]) {
      const stored = props({ ...mode, [key]: settings });
      expect(validateVisualProps(stored)).toEqual([]);
      expect(projectVisualProps(stored)).toStrictEqual(stored);
      const cells = draw(stored).querySelectorAll(selector);
      expect(cells).toHaveLength(settings.count * (kind === "bars" ? items.length : 1));
      for (const cell of cells) {
        expect(cell.parentNode!.style.gap).toBe(`${settings.gap_px}px`);
        expect(cell.style.borderRadius).toBe(`${settings.corner_px}px`);
      }
    }
  }
});

it("rejects invalid modes, incomplete settings, wrong types and out-of-range values in both drawers", () => {
  for (const { kind, props, mode, key } of visuals) {
    const path = `props.${kind}.${key}`;
    for (const [field, invalid] of [
      ["count", [1, 21, 2.5, "10", undefined]], ["gap_px", [-1, 25, NaN, "3", undefined]],
      ["corner_px", [-1, 25, Infinity, false, undefined]],
    ] as const) {
      for (const value of invalid) {
        const stored = props({ ...mode, [key]: { ...segments, [field]: value } });
        expect(validateVisualProps(stored)).toContainEqual(expect.objectContaining({ path: `${path}.${field}` }));
        expect(projectVisualProps(stored)).toStrictEqual(props(mode));
      }
    }
    for (const bad of [null, [], 3, {}, { ...segments, other: true }]) {
      expect(validateVisualProps(props({ ...mode, [key]: bad })).length).toBeGreaterThan(0);
    }
    expect(validateVisualProps(props({ [Object.keys(mode)[0]!]: "dots" })).length).toBeGreaterThan(0);
  }
});

it("rounds each animated bar's value share and paints only its filled segments", () => {
  const stored = bars({ look: "segments", segments });
  const rows = (host: MiniNode) => host.querySelector("[data-lg-dyn-bars]")!.children;
  const filled = (row: MiniNode) => row.querySelectorAll("[data-lg-dyn-bar-seg][data-lg-dyn-filled]").length;
  expect(rows(draw(stored, 250)).map(filled)).toEqual([3, 0, 0]);
  const final = rows(draw(stored));
  expect(final.map(filled)).toEqual([6, 4, 1]);
  final.forEach((row, index) => {
    const cells = row.querySelectorAll("[data-lg-dyn-bar-seg]");
    expect(cells).toHaveLength(10);
    expect(cells[0]!.parentNode!.style.gap).toBe("3px");
    cells.forEach((cell, i) => {
      expect(cell.style.borderRadius).toBe("2px");
      expect(cell.style.backgroundColor).toBe(i < filled(row) ? [palette.good, palette.mid, palette.line][index] : palette.track);
    });
  });
  for (const direction of ["up", "behind_label"]) {
    const shared = bars({ look: "segments", segments, direction, shares: true, items: items.slice(1) });
    expect(rows(draw(shared)).map(filled)).toEqual([9, 1]);
  }
  const percent = draw({ ...stored, fill: { ...stored.fill, show: "percent" } });
  const tips = rows(percent).map(row => row.children[1]!.children[1]!);
  expect(tips.map(tip => tip.textContent)).toEqual(["62%", "37%", "5%"]);
  expect(tips.map(tip => tip.style.insetInlineStart)).toEqual(["62%", "37%", "5%"]);
  const loading = draw({ ...stored, fill: { ...stored.fill, mode: "time" } });
  expect(rows(loading).map(filled)).toEqual([10, 10, 10]);
});

it("draws the chosen block geometry while keeping scale colours, boundaries and the exact marker value", () => {
  const host = draw(scale({ track: "blocks", blocks, zone_messages: [{ zone: 0, message: "First zone" }] }));
  const bar = host.querySelector("[data-lg-dyn-scale-bar]")!;
  const cells = bar.querySelectorAll("[data-lg-dyn-scale-block]");
  expect(cells).toHaveLength(8);
  expect(bar.style.gap).toBe("3px");
  for (const cell of cells) expect(cell.style.borderRadius).toBe("6px");
  expect(cells.map(cell => cell.style.backgroundColor)).toEqual([
    palette.good, palette.good, palette.good, palette.mid, palette.mid, palette.mid, palette.bad, palette.bad,
  ]);
  expect(host.querySelector("[data-lg-dyn-scale-marker]")!.style.left).toBe("30%");
  expect(host.querySelector("[data-lg-dyn-scale-pill]")!.textContent).toBe("You 30");
  expect(host.querySelector("[data-lg-dyn-scale-zone-message]")!.textContent).toBe("First zone");
  expect(host.querySelectorAll("[data-lg-dyn-scale-ticks] span").map(tick => tick.textContent)).toEqual(["0", "40", "70", "100"]);

  const clipped = draw({ ...scale({ track: "blocks", blocks }), min: { num: 40 }, max: { num: 160 } });
  expect(clipped.querySelectorAll("[data-lg-dyn-scale-block]").map(cell => cell.style.backgroundColor)).toEqual([
    palette.mid, palette.mid, palette.bad, palette.bad, palette.track, palette.track, palette.track, palette.track,
  ]);
  expect(clipped.querySelector("[data-lg-dyn-scale-marker]")!.style.left).toBe("0%");
  expect(clipped.querySelector("[data-lg-dyn-scale-pill]")!.textContent).toBe("You 30");
});

it.each(visuals)("preserves the legacy $kind drawing when $key is unset", ({ kind, props, key, selector }) => {
  const stored = props(kind === "scale" ? { track: "blocks" } : {});
  expect(validateVisualProps(stored)).toEqual([]);
  expect(projectVisualProps(stored)).toStrictEqual(stored);
  const host = draw(stored);
  if (kind === "bars") {
    expect(host.querySelectorAll(selector)).toHaveLength(0);
    const rows = host.querySelector("[data-lg-dyn-bars]")!.children;
    expect(rows.map(row => row.children[1]!.children[0]!.style.width)).toEqual(["62%", "37%", "5%"]);
    expect(validateVisualProps(bars({ look: "continuous" }))).toEqual([]);
    for (const extra of [{ look: "continuous" }, { look: "continuous", segments }, { segments }]) {
      const continuous = draw(bars(extra));
      expect(continuous.innerHTML).toBe(host.innerHTML);
      expect(continuous.all().map(node => node.style)).toEqual(host.all().map(node => node.style));
    }
  } else {
    const cells = host.querySelectorAll(selector);
    expect(cells).toHaveLength(zones.length);
    expect(cells.map(cell => cell.style.backgroundColor)).toEqual([palette.good, palette.mid, palette.bad]);
    expect(cells.map(cell => cell.style.marginLeft)).toEqual(["0px", "min(2px, 15%)", "min(2px, 15%)"]);
    expect(host.querySelector("[data-lg-dyn-scale-bar]")!.style.gap).toBeUndefined();
    for (const track of ["smooth", "one_colour"]) {
      expect(draw(scale({ track, [key]: blocks })).querySelectorAll(selector)).toHaveLength(0);
    }
  }
});
