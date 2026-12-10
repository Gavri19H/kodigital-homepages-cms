import { createContext, runInContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const zones = [
  { upto: 18.5, label: "UNDERWEIGHT" }, { upto: 25, label: "NORMAL" },
  { upto: 30, label: "OVERWEIGHT" }, { upto: 40, label: "HIGH" },
];

interface Hooks {
  renderComponent(component: Record<string, unknown>, host: MiniNode): boolean;
  screenEnter(index: number, section: { section_public_id: string }, screen: MiniNode): void;
  answer(key: string, value: unknown): void;
}

function visibleText(node: MiniNode): string {
  if (node.hidden || node.style.display === "none") return "";
  return node.nodeType === 3 ? node.textContent : node.childNodes.map(visibleText).join("");
}

function draw(youLabel: string, show: VisualProps["fill"]["show"], options: { end?: number; spanFormat?: string } = {}) {
  const stored = { props: {
    ...defaultVisualProps("scale"), start: { var: "calc:c1" }, min: { num: 15 }, max: { num: 40 },
    ...(options.end === undefined ? {} : { end: { num: options.end } }),
    scale: { you_label: youLabel, zones }, fill: { mode: "value", seconds: 1, show },
  } };
  expect(visualDef.validate(stored)).toEqual([]);
  const doc = miniDocument('<section data-lg-section-id="result"><div data-lg-dyn="Visual" data-lg-dyn-id="bmi"></div></section>');
  const screen = doc.querySelector("section")!;
  const host = screen.querySelector("div")!;
  host.innerHTML = visualDef.renderServer!(stored);
  const style = { getPropertyValue: () => "" };
  Object.assign(host.querySelector(".lg-dyn-visual")!.style, style);
  let bmi: number | undefined = 27.7;
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  const context = createContext({
    document: doc, window: { __LG_DYN__: { register, vars: (ref: string) => ref === "calc:c1" ? bmi : undefined, emit() {} } },
    getComputedStyle: () => style, matchMedia: () => ({ matches: true }), performance: { now: () => 0 },
    setTimeout: () => 1, clearTimeout() {},
  });
  for (const name of visualDef.packs) runInContext(LG_DYN_PACKS[name]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  const spans = { s1: { var: "calc:c1", format: options.spanFormat } };
  expect(hooks.renderComponent({
    type: "Visual", dyn_id: "bmi", ...visualDef.project(stored), dyn: { vars: { spans } },
  }, host)).toBe(true);
  hooks.screenEnter(0, { section_public_id: "result" }, screen);
  return {
    screen, pill: () => host.querySelector("[data-lg-dyn-scale-pill]"),
    changeBmi(value: number | undefined) { bmi = value; hooks.answer("weight", value); },
  };
}

it.each([
  ["You", "number", "You 27.7"],
  ["You — {{v:s1}}", "none", "You — 27.7"],
  ["You — {{v:s1}}", "number", "You — 27.7"],
  ["BMI (27.7) today", "none", "BMI (27.7) today"],
  ["BMI 27.70", "none", "BMI 27.70"],
] as const)("prints the visitor's value once with label %s and count %s", (label, show, caption) => {
  const { screen, pill } = draw(label, show);
  expect(pill()!.textContent).toBe(caption);
  expect(visibleText(screen).match(/27\.7/g)).toHaveLength(1);
});

it("keeps the picked span's own formatting in the pill", () => {
  expect(draw("You — {{v:s1}}", "none", { spanFormat: "dec2" }).pill()!.textContent).toBe("You — 27.70");
});

it("appends the marker when the label contains a different number", () => {
  expect(draw("Previous: 127.7", "none").pill()!.textContent).toBe("Previous: 127.7 27.7");
});

it("wraps the pill and all four zone labels at word boundaries", () => {
  const { screen, pill } = draw("Your starting point", "none");
  const labels = screen.querySelectorAll("[data-lg-dyn-scale-zone]");
  expect(labels.map(label => label.textContent)).toEqual(zones.map(zone => zone.label));
  for (const label of [pill()!, ...labels]) {
    expect(label.style.overflowWrap).toBe("normal");
    expect(label.style.wordBreak).not.toBe("break-all");
  }
});

it("restores the count and leaves the zones in place when the start value disappears", () => {
  const { screen, pill, changeBmi } = draw("You", "number");
  changeBmi(undefined);
  expect(pill()).toBeNull();
  expect(screen.querySelector("[data-lg-dyn-scale-marker]")).toBeNull();
  expect(visibleText(screen.querySelector("[data-lg-dyn-count]")!)).toBe("0");
  expect(screen.querySelectorAll("[data-lg-dyn-scale-zone]").map(zone => zone.textContent)).toEqual(zones.map(zone => zone.label));
  changeBmi(27.7);
  expect(visibleText(screen).match(/27\.7/g)).toHaveLength(1);
});

it("retains a separate end value and the fill percentage when requested", () => {
  const { screen } = draw("You", "number", { end: 33 });
  expect(visibleText(screen.querySelector("[data-lg-dyn-count]")!)).toBe("33");
  const percent = draw("You", "percent");
  expect(visibleText(percent.screen.querySelector("[data-lg-dyn-count]")!)).toBe("51%");
});
