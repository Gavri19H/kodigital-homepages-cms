import { createContext, runInContext } from "node:vm";
import { beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { projectVisualProps, validateVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Settings = Record<string, unknown>;
const tracks = ["smooth", "blocks", "one_colour"];
const markers = ["dot_bubble", "pin", "line"];
const zones = [
  { upto: 12, label: "Below" }, { upto: 20, label: "Low" },
  { upto: 25, label: "Normal", tone: "good" }, { upto: 30, label: "Elevated", tone: "highlight" },
  { upto: 40, label: "High" },
];
const palette = { good: "#246b41", mid: "#c18f21", bad: "#ad4148", highlight: "#885aa1",
  track: "#adb9c2", line: "#254d72", labels: "#263541" };

function scale(settings: Settings = {}) {
  return { kind: "scale", fill: { mode: "value", seconds: 1, show: "none" }, start: { num: 27.5 },
    min: { num: 15 }, max: { num: 40 }, scale: { you_label: "You", zones, ...settings } };
}

it.each([
  { key: "track", choices: tracks, label: "scale track" },
  { key: "marker_look", choices: markers, label: "scale marker look" },
])("round-trips every $key choice and rejects unknown choices at the stored path", ({ key, choices, label }) => {
  for (const choice of choices) {
    const props = scale({ [key]: choice });
    expect(validateVisualProps(props)).toEqual([]);
    expect(projectVisualProps(props)).toStrictEqual(props);
  }
  for (const invalid of ["custom", 1, null]) {
    const props = scale({ [key]: invalid });
    expect(validateVisualProps(props)).toEqual([{ path: `props.scale.${key}`, code: "invalid_visual_field",
      message: `Choose a supported ${label}.` }]);
    expect(projectVisualProps(props)).toStrictEqual(scale());
  }
});

it("accepts up to 80 characters of reference text, including picked variables", () => {
  for (const reference_mark of ["", "Normal - {{v:normal}}", "a".repeat(80)]) {
    const props = scale({ reference_mark });
    expect(validateVisualProps(props)).toEqual([]);
    expect(projectVisualProps(props)).toStrictEqual(props);
  }
  for (const reference_mark of ["a".repeat(81), 25.1, null]) {
    const props = scale({ reference_mark });
    expect(validateVisualProps(props)).toEqual([{ path: "props.scale.reference_mark", code: "invalid_visual_field",
      message: "The scale reference mark must be text of 80 characters or fewer." }]);
    expect(projectVisualProps(props)).toStrictEqual(scale());
  }
});

interface Hooks {
  renderComponent(component: Settings, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
  answer(key: string, value: unknown): void;
}

let fresh: typeof LG_DYN_PACKS;
beforeAll(async () => { fresh = (await buildDynamicRuntime()).packs; });

function draw(props: Settings, packs = fresh) {
  const saved = { props };
  const doc = miniDocument(`<html lang="en"><body><section data-lg-section-id="result">
    <div data-lg-dyn="Visual" data-lg-dyn-id="bmi">${visualDef.renderServer!(saved)}</div></section></body></html>`);
  const screen = doc.querySelector("section")!;
  const host = screen.children[0]!;
  const root = host.querySelector(".lg-dyn-visual")!;
  for (const [role, colour] of Object.entries(palette)) doc.documentElement.style[`--lg-dyn-visuals-${role}`] = colour;
  const computed = (el: MiniNode) => ({ getPropertyValue: (key: string) => el.style[key] ?? "" });
  Object.defineProperty(root.style, "getPropertyValue", { value: computed(root).getPropertyValue });
  Object.assign(host, { dispatchEvent: () => true });
  const answers: Settings = { "answer:normal": 25.1, "answer:band": "<b>Normal</b>", "answer:empty": "" };
  const spans = { normal: { var: "answer:normal" }, band: { var: "answer:band" }, empty: { var: "answer:empty" } };
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  let frame: ((time: number) => void) | undefined;
  const context = createContext({
    document: doc, window: { __LG_DYN__: { register, vars: (key: string) => answers[key], emit() {} } },
    getComputedStyle: computed, matchMedia: () => ({ matches: false }), performance: { now: () => 0 },
    requestAnimationFrame(cb: (time: number) => void) { frame = cb; return 1; },
    cancelAnimationFrame() { frame = undefined; }, setTimeout: () => 1, clearTimeout() {}, CustomEvent,
  });
  for (const pack of visualDef.packs) runInContext(packs[pack]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "bmi", ...visualDef.project(saved), dyn: { vars: { spans } } }, host)).toBe(true);
  hooks.screenEnter(0, { section_public_id: "result" }, screen);
  return {
    part: (name: string) => root.querySelector(`[data-lg-dyn-scale-${name}]`),
    at(ms: number) { const next = frame; frame = undefined; next?.(ms); },
    answer(key: string, value: unknown) { answers[`answer:${key}`] = value; hooks.answer(key, value); },
    appearance: () => ({ html: host.innerHTML, elements: host.all().map(el => [Reflect.get(el, "dir"), { ...el.style }]) }),
  };
}

it("preserves stored projections and the entire base drawing, including explicit Smooth colours and Dot and bubble", () => {
  for (const props of [
    scale(), { ...scale({ marker: "slides", bubble: "after_marker" }), grid_lines_behind: "dashed" },
    { ...scale({ marker: "at_value" }), max: { num: 50 }, fill: { mode: "value", seconds: 1, show: "number" } },
    { ...scale(), start: { var: "answer:missing" } },
  ]) {
    expect(projectVisualProps(props)).toStrictEqual(props);
    const base = draw(props, LG_DYN_PACKS);
    const absent = draw(props);
    const selected = draw({ ...props, scale: { ...props.scale, track: "smooth", marker_look: "dot_bubble" } });
    for (const ms of [0, 500, 1000]) {
      base.at(ms);
      for (const page of [absent, selected]) {
        page.at(ms);
        expect(page.appearance()).toEqual(base.appearance());
      }
    }
  }
});

const visibleColours = [`color-mix(in srgb, ${palette.good}, ${palette.mid} 50%)`, palette.good, palette.highlight, palette.bad];
it.each(tracks.flatMap(track => markers.map(marker => ({ track, marker }))))(
  "draws the $track track and $marker marker at the BMI value", ({ track, marker }) => {
    const page = draw(scale({ track, marker_look: marker }));
    page.at(1000);
    const bar = page.part("bar")!;
    expect(page.part("labels")!.children.map(el => [el.textContent, el.style.width])).toEqual([
      ["Low", "20%"], ["Normal", "20%"], ["Elevated", "20%"], ["High", "40%"],
    ]);
    expect(page.part("ticks")!.children.map(el => el.textContent)).toEqual(["15", "20", "25", "30", "40"]);
    const blocks = bar.querySelectorAll("[data-lg-dyn-scale-block]");
    if (track === "blocks") {
      expect(blocks.map(block => block.style.backgroundColor)).toEqual(visibleColours);
      expect(blocks[0]!.style.marginLeft).toBe("0px");
      for (const block of blocks.slice(1)) {
        expect(block.style.marginLeft).toContain("2px");
        expect(block.style.width).toContain(`- ${block.style.marginLeft}`);
      }
      expect(bar.style.backgroundImage).toBeUndefined();
    } else {
      expect(blocks).toHaveLength(0);
      if (track === "one_colour") {
        expect(bar.style.backgroundColor).toBe(palette.track);
        expect(bar.style.backgroundImage).toBeUndefined();
      } else {
        const [low, normal, elevated, high] = visibleColours;
        expect(bar.style.backgroundImage).toBe(`linear-gradient(to right, ${low} 0%, ${low} 10%, ${normal} 30%, ${elevated} 50%, ${high} 80%)`);
      }
    }
    const pointer = page.part("marker")!;
    const caption = page.part("pill")!;
    expect([pointer.style.left, caption.style.left, caption.textContent]).toEqual(["50%", "50%", "You 27.5"]);
    expect(pointer.style.backgroundColor).toBe(palette.line);
    if (marker === "pin") {
      expect(pointer.style.clipPath).toBe("polygon(0 0, 100% 0, 50% 100%)");
      expect(pointer.style.bottom).toBe("100%");
    } else if (marker === "line") {
      expect(pointer.style.width).toBe("2px");
      expect(parseFloat(pointer.style.top!)).toBeLessThanOrEqual(0);
      expect(parseFloat(pointer.style.bottom!)).toBeLessThanOrEqual(0);
    } else {
      expect(pointer.style.borderRadius).toBe("50%");
      expect(caption.style.borderRadius).toBe("var(--lg-radius-full)");
    }
  },
);

it("clips blocks to the numeric range and leaves a neutral track beyond the last authored zone", () => {
  const clipped = draw({ ...scale({ track: "blocks" }), min: { num: 25 }, max: { num: 35 } });
  expect(clipped.part("bar")!.querySelectorAll("[data-lg-dyn-scale-block]").map(el => el.style.backgroundColor))
    .toEqual([palette.highlight, palette.bad]);
  expect(clipped.part("labels")!.children.map(el => el.style.width)).toEqual(["50%", "50%"]);
  const extended = draw({ ...scale({ track: "blocks" }), max: { num: 65 } });
  expect(extended.part("remainder")!.style.backgroundColor).toBe(palette.track);
  expect(extended.part("ticks")!.children.at(-1)!.textContent).toBe("65");
});

it.each(["pin", "line"])("honours marker and bubble timing with the %s look", marker_look => {
  const sliding = draw(scale({ marker_look, bubble: "after_marker" }));
  sliding.at(500);
  expect(sliding.part("marker")!.style.left).toBe("43.75%");
  expect(sliding.part("pill")!.style.visibility).toBe("hidden");
  sliding.at(1000);
  expect(sliding.part("pill")!.style.visibility).not.toBe("hidden");
  const settled = draw(scale({ marker_look, marker: "at_value", bubble: "after_marker" }));
  expect(settled.part("marker")!.style.left).toBe("50%");
  expect(settled.part("pill")!.style.visibility).not.toBe("hidden");
});

it("places muted, whole-word reference text at the end of the top row and refills it when an answer changes", () => {
  const page = draw({ ...scale({ reference_mark: "{{v:band}} - {{v:normal}}" }), start: { var: "answer:missing" } });
  const row = page.part("top-row")!;
  const mark = page.part("reference-mark")!;
  expect(page.part("chart")!.children[0]).toBe(row);
  expect(row.children.at(-1)).toBe(mark);
  expect(row.style.justifyContent).toBe("flex-end");
  expect(mark.textContent).toBe("<b>Normal</b> - 25.1");
  expect(mark.children).toHaveLength(0);
  expect(mark.style.color).toBe(palette.labels);
  expect(Number(mark.style.opacity)).toBeGreaterThan(0);
  expect(Number(mark.style.opacity)).toBeLessThan(1);
  expect([mark.style.overflowWrap, mark.style.wordBreak, mark.style.hyphens]).toEqual(["normal", "keep-all", "none"]);
  expect(page.part("marker")).toBeNull();
  page.answer("normal", 24.9);
  expect(page.part("reference-mark")!.textContent).toBe("<b>Normal</b> - 24.9");
});

it("leaves no empty row for blank or unresolved reference text", () => {
  for (const reference_mark of ["", "   ", "{{v:empty}}"]) {
    expect(draw(scale({ reference_mark })).appearance()).toEqual(draw(scale()).appearance());
  }
});
