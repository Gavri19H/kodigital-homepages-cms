import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import "../src/admin/leadgen/inspector/engine";
import { part as bars } from "../src/admin/leadgen/inspector/spec/motion/part-bars-chart";
import { part as scale } from "../src/admin/leadgen/inspector/spec/motion/part-scale";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, projectVisualProps, validateVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LOOK_SCOPE, lookAttrs, partLookSheet } from "../src/public/leadgen/look/css";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { effectiveLook } from "../src/public/leadgen/look/project";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/save";
import type { Looks } from "../src/public/leadgen/look/shape";
import { partLookEdits, partLookRows, partReadBack, partWithoutEchoes, writePartEdits } from "../src/public/leadgen/look/write-through";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const charts = [
  { kind: "scale", entry: "part-scale", mode: "track", on: "blocks", off: "smooth", cell: "[data-lg-dyn-scale-block]" },
  { kind: "bars", entry: "part-bars-chart", mode: "look", on: "segments", off: "continuous", cell: "[data-lg-dyn-bar-seg]" },
] as const;
type Chart = typeof charts[number];
type Node = { type: "Visual"; question_id: string; props: Record<string, unknown>; look?: Looks };

function segmented({ kind, mode, on }: Chart): Node {
  const props = defaultVisualProps(kind);
  return { type: "Visual", question_id: "v", props: { ...props, [kind]: {
    ...props[kind], [mode]: on, [on]: { count: 7, gap_px: 1, corner_px: 0 },
  } } };
}

function save(node: Node, id: string, value: string | number, item?: { path: string; row: number }): Node {
  expect(validateVisualProps(node.props)).toEqual([]);
  const current = { section: { content_json: { components: [node] } }, nodePath: [0] };
  const plan = planLookSave({ scope: "part", targetId: "s", rows: MAP_ROWS, current, control: { id, value, ...item } });
  const requests = lookSaveRequests(plan);
  expect(requests).toHaveLength(1);
  const body = requests[0]!.body as { content_json: { components: Node[] } };
  return body.content_json.components[0]!;
}

const doc = miniDocument("<html><body></body></html>");
const runtime = { vars: vi.fn(), emit: vi.fn() };
let visualHooks: (runtime: object) => {
  renderComponent(component: object, host: MiniNode): boolean;
  screenEnter(index: number, section: object, screen: MiniNode): void;
};
beforeAll(async () => {
  vi.stubGlobal("window", { __LG_DYN__: runtime });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("getComputedStyle", (node: MiniNode) => ({ getPropertyValue: (key: string) => node.style[key] ?? "" }));
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("performance", { now: () => 0 });
  const client = "../src/public/leadgen/dynamic/l6/client/";
  for (const source of ["pack-text", "bars", "scale"]) await vi.importActual(client + source);
  ({ visualHooks } = await vi.importActual<{ visualHooks: typeof visualHooks }>(client + "core"));
});
afterAll(() => vi.unstubAllGlobals());

function draw(node: Node, { kind }: Chart) {
  const view = markupRecord(node, node.look, partLookRows(node));
  const props = projectVisualProps(view.props);
  const screen = doc.createElement("section");
  screen.innerHTML = `<div data-lg-dyn="Visual" data-lg-dyn-id="v">${visualDef.renderServer!({ props })}</div>`;
  const host = screen.children[0]!;
  const root = host.querySelector(`.lg-dyn-visual--${kind}`)!;
  Object.assign(host, { dispatchEvent: () => true });

  // MiniNode has no cascade. Supply only the custom properties emitted for this saved part.
  const id = lookAttrs(node)["data-lg-look"]!;
  host.setAttribute("data-lg-look", id);
  const css = partLookSheet(LOOK_SCOPE, node, { desktopMin: "900px" });
  const selector = `[data-lg-look="${id}"] div.lg-dyn-visual--${kind}`;
  const rule = css.split("}").find(text => text.includes(selector + "{"));
  expect(rule).toBeDefined();
  for (const [, key, value] of rule!.matchAll(/(--lg-dyn-visuals-segment-\w+):([^!;]+)!important/g)) {
    root.style[key!] = value!;
  }
  Object.assign(root.style, { getPropertyValue: (name: string) => root.style[name] ?? "" });
  let frame!: (ms: number) => void;
  vi.stubGlobal("requestAnimationFrame", (callback: typeof frame) => { frame = callback; return 1; });
  const hooks = visualHooks(runtime);
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "v", props }, host)).toBe(true);
  hooks.screenEnter(0, { section_public_id: "s" }, screen);
  frame(1000);
  return { host, props };
}

function checkDrawing(node: Node, chart: Chart, count: number) {
  const { kind, cell, mode, on } = chart;
  const { host, props } = draw(node, chart);
  expect(props[kind]).toMatchObject({ [mode]: on, [on]: { count } });
  const cells = host.querySelectorAll(cell);
  expect(cells).toHaveLength(count);
  expect(cells[0]!.parentNode!.style.gap).toBe("1px");
  for (const drawn of cells) expect(drawn.style.borderRadius).toBe("0px");
}

describe.each(charts)("$kind", chart => {
  const { kind, entry, mode, on, off } = chart;
  const control = `${entry}/style/${mode}`;

  it("moves the variant and all three geometry values into the saved look", () => {
    const saved = save(segmented(chart), control, on);
    expect(saved.props).toStrictEqual(defaultVisualProps(kind));
    expect(saved.look?.chart_drawing).toStrictEqual({
      "place.variant": on, "place.segment_count": 7, "place.gap": 1, "box.corners.all": 0,
    });
  });

  it("draws seven square cells with a one-pixel gap from the saved variant", () => {
    checkDrawing(save(segmented(chart), control, on), chart, 7);
  });

  it("carries the gap and corners when only the count changes", () => {
    const saved = save(segmented(chart), `${entry}/style/segment-count`, 9);
    expect(saved.props[kind]).not.toHaveProperty(on);
    expect(saved.look?.chart_drawing).toStrictEqual({
      "place.segment_count": 9, "place.gap": 1, "box.corners.all": 0,
    });
    checkDrawing(saved, chart, 9);
  });

  it("clears the segment parent in the inspector before writing the default through", () => {
    const before = { components: [segmented(chart)] };
    const opened = partReadBack(before) as typeof before;
    const state = load(opened.components[0], { live: false });
    touch(state, control);
    const part = kind === "scale" ? scale : bars;
    const option = kind === "scale" ? "Smooth colours" : "Continuous";
    const edit = collect(state, part.bindings, () => option, () => {});
    expect(edit.paths).toContain(`props.${kind}.${on}`);
    const draft = { components: [edit.record] };
    const edits = partLookEdits(before, draft, MAP_ROWS, true);
    const saved = writePartEdits(partWithoutEchoes(before, draft), edits);
    expect(saved).toStrictEqual({ components: [{ type: "Visual", question_id: "v", props: defaultVisualProps(kind) }] });
  });

  it("keeps geometry on a panel variant change and draws a continuous track after reopening", () => {
    const node = segmented(chart);
    const section = { content_json: { components: [node] } };
    const current = { section, node, nodePath: [0] };
    const role = "chart_drawing";
    const changes = { "place.variant": off };
    const plan = planLookSave({ scope: "part", targetId: "s", rows: MAP_ROWS, current, role, changes });
    const requests = lookSaveRequests(plan);
    expect(requests).toHaveLength(1);
    const { content_json } = requests[0]!.body as typeof section;
    const saved = content_json.components[0]!;
    const expected = { "place.variant": off, "place.segment_count": 7, "place.gap": 1, "box.corners.all": 0 };
    expect(saved.props).toStrictEqual(defaultVisualProps(kind));
    expect(saved.look?.chart_drawing).toStrictEqual(expected);
    expect(effectiveLook(role, { rows: MAP_ROWS, node: saved.look, old: { part: { node: saved } } })).toStrictEqual(expected);
    const reopened = partReadBack(content_json) as typeof content_json;
    expect(reopened.components[0]!.props[kind]).toMatchObject({
      [mode]: off, [on]: { count: 7, gap_px: 1, corner_px: 0 },
    });
    expect(partWithoutEchoes(content_json, reopened)).toStrictEqual(content_json);

    const { host, props } = draw(saved, chart);
    expect(props[kind]).toMatchObject({ [mode]: off });
    expect(host.querySelectorAll(chart.cell)).toHaveLength(0);
    if (kind === "scale") {
      expect(host.querySelector("[data-lg-dyn-scale-bar]")!.style.backgroundImage).toContain("linear-gradient(");
    } else {
      const bars = host.querySelector("[data-lg-dyn-bars]")!;
      expect(bars.all().map(el => el.style.width)).toContain("50%");
    }
  });
});

it("moves just the selected colour and preserves every bar label and value", () => {
  const node = segmented(charts[1]);
  const first = { label: "First", value: { num: 12 }, colour: "accent" };
  const second = { label: "Second", value: { num: 45 } };
  const third = { label: "Third", value: { num: 78 }, colour: "success" };
  const bars = { ...(node.props.bars as object), items: [first, { ...second, colour: "accent" }, third] };
  const props = { ...node.props, bars, dyn: { chart: { bar_colour: "per_bar" } } };
  const saved = save(structuredClone({ ...node, props }), "part-bars-chart/style/colour", "own_0abC12",
    { path: "props.bars.items.$row.colour", row: 1 });
  expect(saved.props).toStrictEqual({ ...props, bars: { ...bars, items: [first, second, third] } });
  expect(saved.look?.chart_drawing).toStrictEqual({ "box.bar_colour": { items: { 1: "#0abC12" } } });
});
