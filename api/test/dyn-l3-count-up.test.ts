import { runInNewContext } from "node:vm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { toPublicComponent, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { countUpText, parseNumberTokens } from "../src/public/leadgen/dynamic/l3/client/count-up-core";
import type { CountUpOptions } from "../src/public/leadgen/dynamic/l3/options";
import { EVENT_PART_ENTER } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

beforeAll(ensureDynamicRegistered);
afterEach(() => vi.unstubAllGlobals());

describe("counting numbers in authored text", () => {
  it.each([
    { text: "150–300 fewer calories", from: 150, targets: [150, 300], half: "150–263 fewer calories" },
    { text: "2.73×", from: 0, targets: [2.73], half: "2.05×" },
    { text: "500K+", from: 0, targets: [500], half: "375K+" },
    { text: "1,250 steps", from: 0, targets: [1250], half: "938 steps" },
    { text: "7.500 Schritte", from: 0, targets: [7500], half: "5.625 Schritte" },
    { text: "Save 61%", from: 0, targets: [61], half: "Save 46%" },
    { text: "RV1TXT Caf\u00e92 B12: 92 kg / 500K+", from: 0, targets: [92, 500], half: "RV1TXT Caf\u00e92 B12: 69 kg / 375K+" },
    { text: "2,500.80 / 2.500,80", from: 0, targets: [2500.8, 2500.8], half: "1,875.60 / 1.875,60" },
    { text: "1,234,567–1.234.567", from: 0, targets: [1234567, 1234567], half: "925,925–925.925" },
  ])("eases each eligible value and restores $text exactly", ({ text, from, targets, half }) => {
    const tokens = parseNumberTokens(text);
    expect(tokens.map(token => token.value)).toEqual(targets);
    expect(countUpText(text, tokens, from, 1)).toBe(text);
    const mid = countUpText(text, tokens, from, 0.5);
    expect(mid).toBe(half);
    const values = parseNumberTokens(mid);
    tokens.forEach((token, i) => {
      const actual = values[i]!;
      expect(actual.places).toBe(token.places);
      expect(actual.decimal).toBe(token.decimal);
      if (token.value > from) {
        expect(actual.value).toBeGreaterThan(from);
        expect(actual.value).toBeLessThan(token.value);
        const eased = from + (token.value - from) * (1 - (1 - 0.5) ** 2);
        expect(actual.value).toBe(Number(eased.toFixed(token.places)));
      }
    });
  });

  it("keeps the spelling of every value at or below the starting value", () => {
    const text = "−10.20, -1 and 0005.00";
    const tokens = parseNumberTokens(text);
    for (const p of [0, 0.1, 0.5, 0.99, 1]) expect(countUpText(text, tokens, 5, p)).toBe(text);
    const range = "−12.50 to −2.50, +4.50 and 2-10";
    expect(countUpText(range, parseNumberTokens(range), -3, 0.5)).toBe("−12.50 to −2.63, +2.63 and 1-7");
  });
});

type StudioNode = { props?: { text?: string; dyn?: Record<string, unknown> } };
type Binding = { populate(node: StudioNode, root: MiniNode): void; collect(node: StudioNode, root: MiniNode): void };

function inspector() {
  const group = dynInspectorGroups().find(group => group.key === "count_up")!;
  expect(group).toMatchObject({
    lane: "l3", target: { kind: "component", forTypes: ["TextBlock", "QuestionHeadline", "Subheadline"] },
    tab: "motion", title: "Count up",
  });
  expect(group.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`/);
  const register = vi.fn<(key: string, binding: Binding) => void>();
  runInNewContext(group.script, { window: { __LG_STUDIO_DYN__: { group: register } } });
  const [key, binding] = register.mock.calls[0]!;
  expect(key).toBe(group.key);
  const { root } = miniDocument(group.html());
  const labels = root.querySelectorAll("label");
  expect(labels.map(label => label.textContent.trim())).toEqual([
    "Count up when shown", "Count up from", "Count up time (seconds)", "Numbers count one after another",
  ]);
  const [from, seconds] = labels.slice(1, 3).map(label => root.querySelector("#" + label.getAttribute("for"))!);
  return { root, binding, checkbox: labels[0]!.querySelector('[type="checkbox"]')!, from: from!, seconds: seconds! };
}

describe("Motion inspector", () => {
  it("round-trips implicit and explicit settings alongside other options", () => {
    const { root, binding, checkbox, from, seconds } = inspector();
    const settings: CountUpOptions[] = [{}, { from: 0, seconds: 1.5 }, { from: -3.5 }, { seconds: 0.3 }, { from: 150, seconds: 2 }];
    for (const saved of settings) {
      const node = { props: { text: "150–300", dyn: { count_up: saved, vars: { spans: {} } } } };
      const original = structuredClone(node);
      binding.populate(node, root);
      expect([checkbox.checked, from.disabled, seconds.disabled]).toEqual([true, false, false]);
      expect([from.value, seconds.value]).toEqual([String(saved.from ?? 0), String(saved.seconds ?? 1.5)]);
      binding.collect(node, root);
      expect(node).toEqual(original);
      checkbox.checked = false;
      binding.collect(node, root);
      expect(node.props.dyn).toEqual({ vars: { spans: {} } });
    }
  });

  it("enables default settings, saves edits, and removes the last option when unticked", () => {
    const { root, binding, checkbox, from, seconds } = inspector();
    const node: StudioNode = {};
    binding.populate(node, root);
    expect([checkbox.checked, from.disabled, seconds.disabled]).toEqual([false, true, true]);
    binding.collect(node, root);
    expect(node).toEqual({});
    checkbox.checked = true;
    binding.collect(node, root);
    expect(node.props?.dyn?.count_up).toEqual({});
    expect([from.disabled, seconds.disabled]).toEqual([false, false]);
    from.value = "150";
    seconds.value = "2";
    binding.collect(node, root);
    expect(node.props?.dyn?.count_up).toEqual({ from: 150, seconds: 2 });
    checkbox.checked = false;
    binding.collect(node, root);
    expect(node.props).not.toHaveProperty("dyn");
    expect([from.disabled, seconds.disabled]).toEqual([true, true]);
  });
});

// Exercise the registered browser hook with the public projection and a
// deterministic frame clock. Supply the text nodes that a SHOW_TEXT walk visits.
interface VisitorHooks {
  decorateComponent(component: PublicSectionComponent, element: MiniNode): void;
  screenEnter(index: number, section: object, root: { contains(el: unknown): boolean }): void;
  screenLeave(index: number, section: object): void;
}

async function visitor(copy: string[], saved: CountUpOptions = {}, reduce = false, theme = "") {
  const { countUpHooks } = await vi.importActual<{ countUpHooks: VisitorHooks }>("../src/public/leadgen/dynamic/l3/client/count-up");
  const { partHooks } = await vi.importActual<{ partHooks: VisitorHooks[] }>("../src/public/leadgen/dynamic/l3/client/parts");
  expect(partHooks).toContain(countUpHooks);
  const doc = miniDocument("<html><body><p></p></body></html>");
  const el = Object.assign(doc.querySelector("p")!, { dataset: {} as Record<string, string> });
  for (const text of copy) el.appendChild(doc.createTextNode(text));
  function textNodes(root: MiniNode): { data: string }[] {
    return root.childNodes.flatMap(child => child.nodeType === 3 ? [{
      get data() { return child.text; }, set data(value: string) { child.text = value; },
    }] : textNodes(child));
  }
  const screen = { contains: (part: unknown) => el === part };
  const { documentElement } = doc;
  vi.stubGlobal("Node", { TEXT_NODE: 3 });
  vi.stubGlobal("NodeFilter", { SHOW_TEXT: 4 });
  vi.stubGlobal("document", { ...doc, createTreeWalker(root: MiniNode, mask: number) {
    expect(mask).toBe(4);
    const nodes = textNodes(root).values();
    return { nextNode: () => nodes.next().value ?? null };
  } });
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: reduce && query === "(prefers-reduced-motion: reduce)" }));
  vi.stubGlobal("getComputedStyle", (root: unknown) => {
    expect(root).toBe(documentElement);
    return { getPropertyValue: (name: string) => name === "--lg-dyn-motion-reduce" ? theme : "" };
  });
  let now = 0;
  let id = 0;
  const frames = new Map<number, (time: number) => void>();
  vi.stubGlobal("performance", { now: () => now });
  vi.stubGlobal("requestAnimationFrame", (draw: (time: number) => void) => { frames.set(++id, draw); return id; });
  vi.stubGlobal("cancelAnimationFrame", (key: number) => frames.delete(key));
  countUpHooks.decorateComponent(toPublicComponent({
    type: "TextBlock", question_id: "estimate", props: { text: copy.join(""), dyn: { count_up: saved } },
  }), el);
  return {
    el, get texts() { return textNodes(el); }, frames, text: () => el.textContent,
    enter: () => countUpHooks.screenEnter(0, {}, screen), leave: () => countUpHooks.screenLeave(0, {}),
    motionStart: () => el.fire(EVENT_PART_ENTER),
    frame(time: number) {
      now = time;
      for (const [key, draw] of [...frames]) if (frames.delete(key)) draw(time);
    },
  };
}

describe("visitor screen visits", () => {
  it("counts the picked weight while the digits in the surrounding copy stay literal", async () => {
    const raw = "RV1TXT Day 2: You weigh {{v:w}} kg";
    const ui = await visitor([raw]);
    const { renderInto } = await vi.importActual<{
      renderInto(target: MiniNode, raw: string, spans: Record<string, { var: string }>, resolve: () => number): void;
    }>("../src/public/leadgen/dynamic/l1/client/fill");
    ui.enter();
    renderInto(ui.el, raw, { w: { var: "answer:weight" } }, () => 85);
    ui.frame(100);
    expect(ui.text()).toBe("RV1TXT Day 2: You weigh 0 kg");
    ui.frame(850);
    expect(ui.text()).toBe("RV1TXT Day 2: You weigh 64 kg");
    ui.frame(1600);
    expect(ui.text()).toBe("RV1TXT Day 2: You weigh 85 kg");
    ui.leave();
  });

  it("reads filled text on the first frame and restores it on leave and completion", async () => {
    const ui = await visitor(["150–", "{{v:estimate}} fewer calories"], { from: 150, seconds: 2 });
    ui.enter();
    expect(ui.el.dataset.lgCountup).toBeUndefined();
    ui.texts[1]!.data = "300 fewer calories";
    ui.frame(16);
    expect(ui.el.dataset.lgCountup).toBe("running");
    expect(ui.text()).toBe("150–150 fewer calories");
    ui.frame(1016);
    expect(ui.text()).toBe("150–263 fewer calories");
    ui.leave();
    expect(ui.text()).toBe("150–300 fewer calories");
    expect(ui.frames.size).toBe(0);
    ui.enter();
    ui.texts[1]!.data = "400 fewer calories";
    ui.frame(1100);
    ui.frame(2100);
    expect(ui.text()).toBe("150–338 fewer calories");
    ui.frame(3100);
    expect(ui.text()).toBe("150–400 fewer calories");
    expect(ui.el.dataset.lgCountup).toBe("done");
    ui.enter();
    expect(ui.frames.size).toBe(0);
    ui.leave();
  });

  it.each([true, false])("waits for Motion once per visit (pending before screenEnter = %s)", async pendingBeforeEnter => {
    const ui = await visitor(["2.73×", " / 500K+"]);
    if (pendingBeforeEnter) ui.el.dataset.lgMotion = "pending";
    ui.enter();
    ui.el.dataset.lgMotion = "pending";
    ui.frame(100);
    expect(ui.text()).toBe("2.73× / 500K+");
    expect(ui.el.dataset.lgCountup).toBeUndefined();
    ui.leave();
    ui.motionStart();
    expect(ui.frames.size).toBe(0);
    ui.enter();
    delete ui.el.dataset.lgMotion;
    ui.motionStart();
    expect(ui.text()).toBe("0.00× / 0K+");
    ui.frame(850);
    expect(ui.text()).toBe("2.05× / 375K+");
    ui.motionStart();
    ui.frame(1600);
    expect(ui.text()).toBe("2.73× / 500K+");
    expect(ui.el.dataset.lgCountup).toBe("done");
    ui.leave();
  });

  it.each(["", "1", " 0 "])("honors reduced motion and its theme setting %j", async theme => {
    const ui = await visitor(["2.73×"], {}, true, theme);
    ui.el.dataset.lgMotion = "pending";
    ui.enter();
    ui.motionStart();
    if (theme.trim() === "0") {
      expect(ui.el.dataset.lgCountup).toBe("running");
      expect(ui.text()).toBe("0.00×");
    } else {
      expect(ui.el.dataset.lgCountup).toBe("done");
      expect(ui.text()).toBe("2.73×");
      expect(ui.frames.size).toBe(0);
    }
    ui.leave();
  });
});
