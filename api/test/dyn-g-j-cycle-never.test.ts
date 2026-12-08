// G-J3: a Visual cycle node can be set to "Never" so it is drawn unlit.
import { createContext, runInContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { defaultVisualProps, projectVisualProps, validateVisualProps, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Cycle = NonNullable<VisualProps["cycle"]>;
const palette = { line: "#184c62", track: "#a7bcc4", labels: "#193741", highlight: "#1c7965" };

function cycleProps(nodes: Cycle["nodes"]): VisualProps {
  return { ...defaultVisualProps("cycle"), cycle: { nodes, reveal: "all" } };
}

it("accepts Never as a node's lighting rule and keeps it in the public projection", () => {
  const props = cycleProps([
    { label: "Cortisol", lit: { always: true } },
    { label: "Stress", lit: { never: true } },
    { label: "Poor sleep", lit: { var: "answer:sleep", op: "eq", value: "poor" } },
  ]);
  expect(validateVisualProps(props)).toEqual([]);
  expect(projectVisualProps(props).cycle!.nodes.map(node => node.lit)).toEqual([
    { always: true }, { never: true }, { var: "answer:sleep", op: "eq", value: "poor" },
  ]);
});

it("refuses a node rule that mixes Never with Always or a variable, or is not true", () => {
  const base = defaultVisualProps("cycle");
  const withLit = (lit: unknown) => ({ ...base, cycle: { ...base.cycle!, nodes: [{ label: "A", lit }, ...base.cycle!.nodes.slice(1)] } });
  for (const lit of [{ never: true, always: true }, { never: true, var: "answer:x", op: "eq", value: "y" }, { never: false }]) {
    const issues = validateVisualProps(withLit(lit));
    expect(issues.length, JSON.stringify(lit)).toBeGreaterThan(0);
    expect(issues[0]!.path.startsWith("props.cycle.nodes[0].lit")).toBe(true);
  }
});

it("draws a Never node unlit even when every answer is given, beside lit Always nodes", () => {
  const doc = miniDocument('<html><body><section data-lg-section-id="result"></section></body></html>');
  const screen = doc.querySelector("section")!;
  for (const [token, value] of Object.entries(palette)) doc.documentElement.style[`--lg-dyn-visuals-${token}`] = value;
  const register = vi.fn<(lane: string, hooks: { renderComponent(comp: Record<string, unknown>, host: MiniNode): boolean }) => void>();
  const computed = (el: MiniNode) => ({ getPropertyValue: (key: string) => el.style[key] ?? "" });
  const context = createContext({
    window: { __LG_DYN__: { register, vars: () => "poor", emit: vi.fn() } },
    document: { ...doc, createElementNS: (_ns: string, tag: string) => doc.createElement(tag) },
    CSS: undefined, getComputedStyle: computed, matchMedia: () => ({ matches: true }), performance: { now: Date.now },
    requestAnimationFrame: (cb: (t: number) => void) => setTimeout(() => cb(Date.now()), 10),
    cancelAnimationFrame: clearTimeout, clearTimeout, setTimeout, CustomEvent,
  });
  for (const pack of visualDef.packs) runInContext(LG_DYN_PACKS[pack]!.js, context);
  const hooks = register.mock.calls.find(([lane]) => lane === "l6")![1];
  const props = cycleProps([
    { label: "Cortisol", lit: { always: true } },
    { label: "Stress", lit: { never: true } },
    { label: "Poor sleep", lit: { var: "answer:sleep", op: "eq", value: "poor" } },
    { label: "Weight gain", lit: { never: true } },
  ]);
  const host = screen.appendChild(doc.createElement("div"));
  host.setAttribute("data-lg-dyn", "Visual");
  host.setAttribute("data-lg-dyn-id", "p1");
  host.innerHTML = visualDef.renderServer!({ props });
  const root = host.querySelector(".lg-dyn-visual")!;
  Object.assign(root.style, computed(root));
  Object.assign(host, { dispatchEvent: () => true });
  expect(hooks.renderComponent({ type: "Visual", dyn_id: "p1", props }, host)).toBe(true);
  const pills = root.querySelectorAll("span");
  expect(pills.map(el => el.textContent)).toEqual(["Cortisol", "Stress", "Poor sleep", "Weight gain"]);
  const lit = pills.filter(el => el.style.borderColor === palette.highlight).map(el => el.textContent);
  expect(lit).toEqual(["Cortisol", "Poor sleep"]);
  expect(pills.filter(el => el.style.opacity === "0.6").map(el => el.textContent)).toEqual(["Stress", "Weight gain"]);
});
