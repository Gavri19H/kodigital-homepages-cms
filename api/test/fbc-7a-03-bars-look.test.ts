import { createContext, runInContext } from "node:vm";
import { beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { buttonIconSvg } from "../src/public/leadgen/dynamic/l4/icons";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { projectVisualProps, validateVisualProps, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Bars = NonNullable<VisualProps["bars"]>;
const directions = ["across", "up", "behind_label"] as const;
const positions = ["end_row", "inside_bar", "above_bar"] as const;
const energy = { label: "Energy", value: { num: 50 } };
const palette = { labels: "#142335", track: "#dbe3ed", good: "#287040" };
let packs: typeof LG_DYN_PACKS;
beforeAll(async () => { packs = (await buildDynamicRuntime()).packs; });

function saved(bars: Partial<Bars> = {}, show: VisualProps["fill"]["show"] = "percent"): VisualProps {
  return { kind: "bars", fill: { mode: "value", seconds: 1, show },
    bars: { direction: "across", shares: false, items: [energy], ...bars } };
}

interface Hooks {
  renderComponent(comp: Record<string, unknown>, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
  answer(key: string, value: unknown): void;
}

function mount(props: VisualProps, values: Record<string, unknown> = {}, assets = packs) {
  const node = { type: "Visual", props };
  const doc = miniDocument(`<html lang="en"><body><section data-lg-section-id="results">
    <div data-lg-dyn="Visual" data-lg-dyn-id="bars">${visualDef.renderServer!(node)}</div></section></body></html>`);
  const screen = doc.querySelector("section")!;
  const host = screen.children[0]!;
  const root = host.children[0]!;
  const computed = (el: MiniNode) => ({ getPropertyValue: (key: string) => el.style[key] ?? "" });
  Object.assign(root.style, computed(root));
  Object.assign(host, { dispatchEvent: () => true });
  for (const [role, color] of Object.entries(palette)) doc.documentElement.style["--lg-dyn-visuals-" + role] = color;
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  let frame!: (ms: number) => void;
  const context = createContext({
    window: { __LG_DYN__: { register, vars: (key: string) => values[key], emit: vi.fn() } },
    document: doc, getComputedStyle: computed, matchMedia: () => ({ matches: false }), CustomEvent,
    performance: { now: () => 0 }, requestAnimationFrame: (callback: typeof frame) => { frame = callback; return 1; },
    cancelAnimationFrame() {}, setTimeout: () => 1, clearTimeout() {},
  });
  for (const pack of visualDef.packs) runInContext(assets[pack]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  const projected = visualDef.project(node);
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "bars", ...projected }, host)).toBe(true);
  hooks.screenEnter(0, { section_public_id: "results" }, screen);
  return {
    chart: () => root.querySelector("[data-lg-dyn-bars]")!, projected: projected.props as VisualProps,
    frame: (ms: number) => frame(ms),
    answer(key: string, value: unknown) {
      values["answer:" + key] = value;
      hooks.answer(key, value);
    },
  };
}

function trackOf(row: MiniNode) {
  return row.all().find(el => el.style.borderRadius === "var(--lg-radius-full)")!;
}

it.each(directions)("keeps the legacy %s projection, markup and styles when all look settings are absent", direction => {
  for (const show of ["none", "number", "percent"] as const) {
    const props = saved({ direction }, show);
    expect(validateVisualProps(props)).toEqual([]);
    expect(JSON.stringify(projectVisualProps(props))).toBe(JSON.stringify(props));
    const page = mount(props);
    const previous = mount(props, {}, LG_DYN_PACKS);
    page.frame(1000);
    previous.frame(1000);
    const chart = page.chart();
    expect(chart.all().map(el => el.style)).toEqual(previous.chart().all().map(el => el.style));
    const name = "<div>Energy</div>";
    const tip = show === "number" ? '<div data-lg-dyn-bar-value="">50</div>' : show === "percent" ? "<div>50%</div>" : "";
    const inTrack = direction !== "behind_label" && show === "percent";
    const track = "<div><div></div>" + (inTrack ? tip : "") + "</div>";
    const outside = inTrack ? "" : tip;
    expect(chart.innerHTML).toBe("<div>" + (direction === "up" ? track + outside + name : name + track + outside) + "</div>");
    expect(chart.style.flexDirection).toBe(direction === "up" ? "row" : "column");
    expect(trackOf(chart.children[0]!).children[0]!.style[direction === "up" ? "height" : "width"]).toBe("50%");
  }
});

it("projects the requested settings and resolves only visible catalogue icons from the Button library", () => {
  const icons = ["clock", "google-play", "🌙", "👩🏽‍💻", "🇮🇱", "1\u20e3", "❤", "🏳\u200d🌈"];
  const items = icons.map(icon => ({ ...energy, icon }));
  for (const style of [undefined, "none", "plain", "circle"] as const) {
    for (const position of positions) {
      const props = saved({ items, ...(style && { icon: style }), value_position: position, sort: "biggest_first" });
      const original = structuredClone(props);
      expect(validateVisualProps(props)).toEqual([]);
      const projected = projectVisualProps(props);
      expect(projected.bars).toEqual({ ...props.bars, items: items.map(item => {
        const svg = (style === "plain" || style === "circle") && buttonIconSvg(item.icon);
        return svg ? { ...item, icon_svg: svg } : item;
      }) });
      expect(props).toEqual(original);
    }
  }
});

it.each([
  ["icon", ["rounded", "", true, null], "Choose a supported bar icon style."],
  ["sort", ["as_listed", "descending", true, null], "Choose a supported bar order."],
  ["value_position", ["below", "", 1, null], "Choose a supported bar value position."],
] as const)("rejects invalid %s at the setting and omits it from the projection", (key, values, message) => {
  for (const value of values) {
    const props = saved({ [key]: value });
    expect(validateVisualProps(props)).toEqual([{ path: "props.bars." + key, code: "invalid_visual_field", message }]);
    expect(projectVisualProps(props)).toStrictEqual(saved());
  }
});

it("rejects invalid item icons and accepts SVG only from the catalogue", () => {
  for (const icon of ["", "not-in-the-list", "constructor", "none", "7", "🌙🌙", "🌙 words", "<b>🌙</b>", 3, null]) {
    const props = { ...saved(), bars: { ...saved().bars, items: [{ ...energy, icon }] } };
    expect(validateVisualProps(props)).toEqual([{ path: "props.bars.items[0].icon", code: "invalid_visual_field",
      message: "Choose a Button icon or enter one emoji for this bar." }]);
    expect(projectVisualProps(props)).toStrictEqual(saved());
  }
  const props = saved({ icon: "plain", items: [{ ...energy, icon: "clock", icon_svg: "<b>custom</b>" }] });
  expect(validateVisualProps(props)).toMatchObject([{ path: "props.bars.items[0].icon_svg", code: "unknown_visual_field" }]);
  expect(projectVisualProps(props).bars!.items[0]!.icon_svg).toBe(buttonIconSvg("clock"));
});

it.each(directions)("draws %s icons beside the words and keeps the completion tick separate", direction => {
  const items = [{ ...energy, label: "<b>Rest</b>", icon: "🌙" }, { ...energy, icon: "copy" }, { ...energy }];
  for (const style of [undefined, "none", "plain", "circle"] as const) {
    const page = mount(saved({ direction, tick: true, items, ...(style && { icon: style }) }));
    page.frame(1000);
    const chart = page.chart();
    const glyphs = chart.querySelectorAll("[data-lg-dyn-bar-icon]");
    if (!style || style === "none") { expect(glyphs).toHaveLength(0); continue; }
    expect(glyphs).toHaveLength(2);
    for (const [i, glyph] of glyphs.entries()) {
      expect(glyph.getAttribute("aria-hidden")).toBe("true");
      expect(glyph.style.color).toBe(palette.labels);
      expect(glyph.style.borderRadius).toBe(style === "circle" ? "50%" : undefined);
      expect(glyph.style.backgroundColor).toBe(style === "circle" ? palette.track : undefined);
      const [first, words] = glyph.parentNode!.children;
      expect(first).toBe(glyph);
      expect(words!.textContent).toBe(items[i]!.label);
      expect(words!.children).toHaveLength(0);
      const tick = chart.children[i]!.querySelector("[data-lg-dyn-bar-tick]")!;
      expect(tick.parentNode).toBe(glyph.parentNode!.parentNode);
      expect(tick.hidden).toBe(false);
      expect(tick.style.color).toBe(palette.good);
    }
    expect(glyphs[0]!.textContent).toBe("🌙");
    expect(glyphs[1]!.querySelector("svg path")!.getAttribute("d")).toBe(
      miniDocument(buttonIconSvg("copy")!).querySelector("path")!.getAttribute("d"));
  }
});

it.each(directions)("sorts %s by resolved value without reassigning a rounded share or changing stored order", direction => {
  const items: Bars["items"] = [
    { label: "First", value: { num: 1 } }, { label: "Picked", value: { var: "answer:weight" } },
    { label: "Last", value: { num: 2 } },
  ];
  const props = saved({ items, shares: true, direction, sort: "biggest_first" });
  const page = mount(props, { "answer:weight": 5 });
  page.frame(1000);
  function read() {
    return page.chart().children.map(row => {
      const name = row.children[direction === "up" ? 1 : 0]!;
      const track = trackOf(row);
      const value = direction === "behind_label" ? row.children[2]! : track.children[1]!;
      const fill = track.children[0]!;
      return [name.textContent, value.textContent, parseFloat(fill.style[direction === "up" ? "height" : "width"]!)];
    });
  }
  // Both 1/8 and 5/8 have a half-point remainder. The first authored bar keeps that point.
  expect(read()).toEqual([["Picked", "62%", 62.5], ["Last", "25%", 25], ["First", "13%", 12.5]]);
  page.answer("weight", 1);
  expect(read()).toEqual([["Last", "50%", 50], ["First", "25%", 25], ["Picked", "25%", 25]]);
  for (const source of [props, page.projected]) expect(source.bars!.items.map(item => item.label)).toEqual(["First", "Picked", "Last"]);
});

it("keeps zero, negative, formatted and unresolved values attached to their bars when sorted", () => {
  const items: Bars["items"] = [
    { label: "Words", value: { var: "answer:words", format: "as_is" } }, { label: "Negative", value: { num: -3 } },
    { label: "Zero", value: { num: 0 } }, { label: "", value: { var: "answer:missing" } },
  ];
  const page = mount(saved({ items, sort: "biggest_first", value_position: "end_row" }, "number"), { "answer:words": "Sometimes" });
  page.frame(1000);
  expect(page.chart().children.map(row => row.textContent)).toEqual(["Zero0", "Negative-3", "WordsSometimes"]);
});

for (const direction of directions) {
  it.each(positions)(`places %s values in the ${direction} layout and keeps their animation and tick`, position => {
    for (const show of ["number", "percent"] as const) {
      const page = mount(saved({ direction, value_position: position, tick: true }, show));
      page.frame(500);
      const row = page.chart().children[0]!;
      const track = trackOf(row);
      const tip = row.querySelector("[data-lg-dyn-bar-position]")!;
      const tick = row.querySelector("[data-lg-dyn-bar-tick]")!;
      const name = tick.parentNode!;
      expect(tip.getAttribute("data-lg-dyn-bar-position")).toBe(position);
      expect(tip.textContent).toBe(show === "number" ? "25" : "25%");
      expect(tip.hidden).toBe(false);
      expect(tick.hidden).toBe(true);
      expect(track.children[0]!.style[direction === "up" ? "height" : "width"]).toBe("25%");
      if (position === "end_row") {
        expect(tip.parentNode).toBe(direction === "behind_label" ? row : name);
        expect(tip.style.marginInlineStart).toBe("auto");
      } else if (position === "inside_bar") {
        expect(tip.parentNode).toBe(direction === "behind_label" ? row : track);
        if (direction === "behind_label") expect(track.style.inset).toBe("0");
        else {
          expect(tip.style.gridArea).toBe(track.children[0]!.style.gridArea);
          expect(track.style.minHeight).toBe(direction === "up" ? "8em" : "1.6em");
        }
      } else {
        const box = direction === "behind_label" ? track.parentNode! : track;
        expect(row.children.indexOf(tip) + 1).toBe(row.children.indexOf(box));
        if (direction === "up") {
          expect(tip.style.transform).toBe("translateY(6em)");
          expect([tip, track, name].map(el => el.style.gridRow)).toEqual(["1", "2", "3"]);
        }
      }
      page.frame(1000);
      expect(tip.textContent).toBe(show === "number" ? "50" : "50%");
      expect(tip.hidden).toBe(true);
      expect(tick.hidden).toBe(false);
    }
    const hidden = mount(saved({ direction, value_position: position }, "none")).chart();
    expect(hidden.innerHTML).toBe(mount(saved({ direction }, "none")).chart().innerHTML);
  });
}
