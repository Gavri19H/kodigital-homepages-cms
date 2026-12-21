import { createContext, runInContext } from "node:vm";
import { beforeAll, expect, it } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { lookCss } from "../src/public/leadgen/look/css";
import type { LookValues } from "../src/public/leadgen/look/shape";
import { computedStyle, parseDom, rulesFor } from "./helpers/leadgen-visible-paint";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

let packs: Awaited<ReturnType<typeof buildDynamicRuntime>>["packs"];
beforeAll(async () => { packs = (await buildDynamicRuntime()).packs; });

function ring(settings?: VisualProps["ring"]): VisualProps {
  return { ...defaultVisualProps("ring"), end: { num: 40 }, ring: settings };
}

function lineWithCallout(): VisualProps {
  const props = defaultVisualProps("line");
  props.line!.callout = { point: "end", text: "Goal" };
  return props;
}

function page(props: VisualProps, fallback = false) {
  const doc = miniDocument(`<html><head><style id="look"></style></head><body><main id="lg-funnel-root">
    <div data-lg-dyn="Visual" data-lg-dyn-id="chart">${fallback ? "" : visualDef.renderServer!({ props })}</div>
    </main></body></html>`);
  const host = doc.querySelector("[data-lg-dyn]")!;
  const root = host.querySelector(".lg-dyn-visual") ?? host;
  const computed = (el: MiniNode) => ({ getPropertyValue: (key: string) => el.style[key] ?? "" });
  Object.assign(root.style, computed(root));
  type Hooks = { renderComponent(node: Record<string, unknown>, host: MiniNode): boolean };
  let hooks!: Hooks;
  const register = (lane: string, installed: Hooks) => { if (lane === "l6") hooks = installed; };
  const context = createContext({
    window: { __LG_DYN__: { register, vars: () => undefined, emit: () => {} } },
    document: { ...doc, createElementNS: (_ns: string, tag: string) => doc.createElement(tag) },
    getComputedStyle: computed, matchMedia: () => ({ matches: false }),
  });
  for (const name of visualDef.packs) runInContext(packs[name]!.js, context);
  function draw(next = props) {
    expect(hooks.renderComponent({ type: "Visual", dyn_id: "chart", props: next }, host)).toBe(true);
    expect(root.querySelector("svg")).not.toBeNull();
  }
  function layout(look: LookValues = {}) {
    // The visitor sheet precedes the drawer style. Use the visitor branch of :is() and one rule per line for rulesFor.
    doc.getElementById("look")!.textContent = lookCss("#lg-funnel-root", { chart_drawing: look }, { desktopMin: "760px" });
    const css = doc.head!.textContent.replaceAll("}", "}\n");
    const tree = parseDom(doc.body!.innerHTML);
    const target = tree.find(el => fallback ? el.attrs.has("data-lg-dyn") : el.classes.has("lg-dyn-visual"))!;
    // MiniNode stores CSSOM writes separately from the serialized style attribute.
    if (root.style.display) target.inline.set("display", root.style.display);
    if (root.style.placeItems) target.inline.set("place-items", root.style.placeItems);
    return computedStyle(rulesFor(css, "desktop"), target, tree);
  }
  draw();
  return { doc, root, draw, layout };
}

it.each([
  ["full", ring({ pulse_tick: "pulse_once" })], ["half", ring({ look: "half" })],
  ["centre rows", ring({ word: "Ready" })], ["dot", ring({ look: "dot" })],
] as const)("keeps the centred grid even when the ring never fills (%s)", (_, props) => {
  const { root, layout } = page(props);
  expect(root.style.placeItems).toBeUndefined();
  const style = layout();
  expect(style.get("display")).toEqual({ selector: "[data-lg-ring-grid]", value: "grid" });
  expect(style.get("place-items")).toEqual({ selector: "[data-lg-ring-grid]", value: "center" });
});

it("contains the chart margin only while the line has a callout", () => {
  const { root, draw, layout } = page(lineWithCallout());
  expect(root.querySelector("[data-lg-dyn-line-callout]")).not.toBeNull();
  expect(layout().get("display")).toEqual({ selector: "[data-lg-line-flow]", value: "flow-root" });
  draw(defaultVisualProps("line"));
  expect(root.hasAttribute("data-lg-line-flow")).toBe(false);
  expect(layout().has("display")).toBe(false);
});

it.each([
  ["ring", ring(), "data-lg-ring-grid"], ["line", lineWithCallout(), "data-lg-line-flow"],
] as const)("%s marks the fallback host on every draw and shares one head style", (kind, props, marker) => {
  const { doc, root, draw, layout } = page(props, true);
  const id = `lg-dyn-${kind}-layout`;
  expect(doc.getElementById(id)?.parentNode).toBe(doc.head);
  expect(root.hasAttribute(marker)).toBe(true);
  root.removeAttribute(marker);
  draw();
  expect(root.hasAttribute(marker)).toBe(true);
  expect(root.style.display).toBeUndefined();
  expect(doc.querySelectorAll(`style#${id}`)).toHaveLength(1);
  expect(layout().get("display")?.value).toBe(kind === "ring" ? "grid" : "flow-root");
});

it.each([ring(), lineWithCallout()])("lets chart_drawing hide or lay out the $kind host as a row", props => {
  const { root, layout } = page(props);
  expect(root.style.display).toBeUndefined();
  expect(layout({ "box.visible": false }).get("display")?.value).toBe("none");
  const row = layout({ "place.layout": "row" });
  expect(row.get("display")?.value).toBe("flex");
  expect(row.get("flex-direction")?.value).toBe("row");
});
