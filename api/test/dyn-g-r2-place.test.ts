// Round 3 N-11 (a container sits on a picked corner of the part above it, live
// 03 "Goal reached" pill on the ring) and N-12 (Steps: lines in a theme colour
// between the items, live 35 "How it works"). Real server markup, real config.
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, packsFor } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Fields = Record<string, unknown>;
type Node = LeadgenComponentNode & { props: { dyn?: Fields } & Fields; children?: Node[] };

const text = (id: string, value: string): Node => ({ type: "TextBlock", question_id: id, props: { role: "body", text: value } });
const stack = (id: string, children: Node[], dyn?: Fields, props: Fields = {}): Node =>
  ({ type: "Stack", question_id: id, children, props: { ...props, ...(dyn && { dyn }) } }) as Node;

function errors(node: Node) {
  return validateSectionContent({ components: [node] }).errors;
}

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

describe("N-11 corner and N-12 steps: save gate", () => {
  it("publishes a picked corner and the step lines with an optional theme colour", () => {
    const badge = stack("badge", [text("pill", "Goal reached!")], { corner: { at: "top_right" } });
    expect(errors(badge)).toEqual([]);
    expect(toPublicComponent(badge).dyn?.corner).toStrictEqual({ at: "top_right" });
    const steps = stack("how", [text("a", "1"), text("b", "2")], { steps: {} });
    expect(errors(steps)).toEqual([]);
    expect(toPublicComponent(steps).dyn?.steps).toStrictEqual({ colour: "border" });
    expect(toPublicComponent(stack("how", [], { steps: { colour: "brand_primary" } })).dyn?.steps).toStrictEqual({ colour: "brand_primary" });
  });

  it("rejects a corner that is not on the list, a corner with Pull up, and a typed line colour", () => {
    const path = (key: string) => expect.objectContaining({ path: expect.stringContaining(`props.dyn.${key}`) });
    expect(errors(stack("x", [], { corner: { at: "middle" } }))).toContainEqual(path("corner.at"));
    expect(errors(stack("x", [], { corner: { at: "top_left" }, pull_up: { step: "sm" } }))).toContainEqual(path("corner.at"));
    expect(errors(stack("x", [], { steps: { colour: "#E2E8F0" } }))).toContainEqual(path("steps.colour"));
    expect(errors({ ...text("t", "x"), props: { text: "x", dyn: { corner: { at: "top_left" } } } })).toContainEqual(path("corner"));
  });

  it("loads the place pack only for a container that uses a corner or steps, and renders the server markup unchanged", () => {
    const section = (components: unknown[]) => ({
      section_index: 0, section_public_id: "s", headline: "", continue_mode: "button", address_validation_enabled: false,
      section_mapping_version: 1, answer_mapping_version: "0", components,
    });
    const plain = stack("how", [text("a", "1")], { limit: { max: 3 } });
    const used = stack("how", [text("a", "1")], { limit: { max: 3 }, steps: {} });
    const config = (node: Node) => ({ sections: [section([toPublicComponent(node)])] }) as unknown as Parameters<typeof packsFor>[0];
    expect(packsFor(config(plain)).first).not.toContain("l3-place");
    expect(packsFor(config(used)).first).toContain("l3-place");
    expect(renderComponent(used, defaultFunnelDesign)).toBe(renderComponent(plain, defaultFunnelDesign));
  });
});

describe("N-11 corner and N-12 steps: Studio", () => {
  function studio() {
    const group = dynInspectorGroups().find(entry => entry.lane === "l3" && entry.key === "show_as")!;
    expect(group.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`/);
    const document = miniDocument(`<section>${group.html()}</section>`);
    const root = document.querySelector("section")!;
    let handlers: { populate(n: unknown, r: MiniNode): void; collect(n: unknown, r: MiniNode): void } | undefined;
    runInNewContext(group.script, { document, window: { __LG_STUDIO_DYN__: { group(_k: string, h: typeof handlers) { handlers = h; } } } });
    const label = (id: string) => root.querySelector(`label[for="${id}"]`)!.textContent;
    return { root, handlers: handlers!, label };
  }

  it("picks a corner of the part above, which replaces Pull up", () => {
    const { root, handlers, label } = studio();
    const node = stack("badge", [text("pill", "Goal reached!")], { pull_up: { step: "sm" } });
    handlers.populate(node, root);
    const corner = root.querySelector("#lg-l3-corner")!;
    expect(label("lg-l3-corner")).toBe("Sit on a corner of the part above");
    expect(corner.querySelectorAll("option").map(o => o.textContent)).toEqual(["No", "Top right", "Top left", "Bottom right", "Bottom left"]);
    corner.value = "top_right";
    handlers.collect(node, root);
    expect(node.props.dyn).toEqual({ corner: { at: "top_right" } });
    expect(errors(node)).toEqual([]);
    handlers.populate(node, root);
    expect(corner.value).toBe("top_right");
    corner.value = "";
    handlers.collect(node, root);
    expect(node.props.dyn).toEqual({});
  });

  it("shows a container as Steps with a picked line colour", () => {
    const { root, handlers, label } = studio();
    const node = stack("how", [text("a", "1"), text("b", "2")]);
    handlers.populate(node, root);
    for (const radio of root.querySelectorAll('input[type="radio"]')) radio.checked = radio.getAttribute("value") === "steps";
    handlers.collect(node, root);
    expect(node.props.dyn).toEqual({ steps: {} });
    expect(root.querySelector("[data-steps-settings]")!.hidden).toBe(false);
    expect(label("lg-l3-steps_colour")).toBe("Line colour between the steps");
    const colour = root.querySelector("#lg-l3-steps_colour")!;
    expect(colour.value).toBe("border");
    colour.value = "success";
    handlers.collect(node, root);
    expect(node.props.dyn).toEqual({ steps: { colour: "success" } });
    expect(errors(node)).toEqual([]);
    handlers.populate(node, root);
    expect(root.querySelector('input[value="steps"]')!.checked).toBe(true);
    for (const radio of root.querySelectorAll('input[type="radio"]')) radio.checked = radio.getAttribute("value") === "list";
    handlers.collect(node, root);
    expect(node.props.dyn).toEqual({});
  });
});

// --- visitor ------------------------------------------------------------------------

type Box = { left: number; top: number; width: number; height: number };

function domFor(html: string, boxes: Record<string, Box> = {}) {
  const document = miniDocument(`<html><head></head><body><section>${html}</section></body></html>`);
  function element(el: MiniNode) {
    const siblings = () => el.parentNode?.childNodes.filter(node => node.nodeType === 1) ?? [];
    Object.defineProperties(el, {
      parentElement: { get: () => el.parentNode?.nodeType === 1 ? el.parentNode : null },
      previousElementSibling: { get: () => siblings()[siblings().indexOf(el) - 1] ?? null },
    });
    const box = boxes[el.getAttribute("data-question-id") ?? ""];
    return Object.assign(el, {
      insertBefore(child: MiniNode, reference: MiniNode) {
        child.parentNode?.removeChild(child);
        el.childNodes.splice(el.childNodes.indexOf(reference), 0, child);
        child.parentNode = el;
        return child;
      },
      getClientRects: () => (box ? [box] : []),
      getBoundingClientRect: () => {
        const b = box ?? { left: 0, top: 0, width: 0, height: 0 };
        return { ...b, right: b.left + b.width, bottom: b.top + b.height };
      },
    });
  }
  document.root.all().forEach(element);
  const create = document.createElement;
  document.createElement = tag => element(create(tag));
  vi.stubGlobal("document", document);
  return document;
}

async function placeHooks() {
  return (await vi.importActual<{ placeHooks: { decorateComponent(c: object, el: MiniNode): void } }>(
    "../src/public/leadgen/dynamic/l3/client/place")).placeHooks;
}

describe("N-11 visitor: corner of the part above", () => {
  it("lays the container over the top-right corner of the part above in one positioned frame", async () => {
    const badge = stack("badge", [text("pill", "Goal reached!")], { corner: { at: "top_right" } });
    const goal = stack("goal", [stack("ring", [text("steps", "7,500")]), badge]);
    const document = domFor(renderComponent(goal, defaultFunnelDesign));
    vi.stubGlobal("window", { getComputedStyle: () => ({ position: "static" }) });
    const el = document.querySelector('[data-question-id="badge"]')!;
    (await placeHooks()).decorateComponent(toPublicComponent(badge), el);
    const frame = document.querySelector("[data-lg-corner-frame]")!;
    expect(frame.parentNode!.getAttribute("data-question-id")).toBe("goal");
    expect(frame.style.position).toBe("relative");
    expect(frame.children.map(child => child.getAttribute("data-question-id"))).toEqual(["ring", "badge"]);
    expect(el.getAttribute("data-lg-corner")).toBe("top_right");
    expect({ ...el.style }).toMatchObject({ position: "absolute", top: "0", right: "0", zIndex: "1", margin: "0" });
    (await placeHooks()).decorateComponent(toPublicComponent(badge), el);
    expect(document.querySelectorAll("[data-lg-corner-frame]")).toHaveLength(1);
  });

  it("stays in place when nothing is above it", async () => {
    const badge = stack("badge", [text("pill", "Goal reached!")], { corner: { at: "bottom_left" } });
    const document = domFor(renderComponent(stack("goal", [badge]), defaultFunnelDesign));
    vi.stubGlobal("window", { getComputedStyle: () => ({ position: "static" }) });
    const el = document.querySelector('[data-question-id="badge"]')!;
    (await placeHooks()).decorateComponent(toPublicComponent(badge), el);
    expect(document.querySelector("[data-lg-corner-frame]")).toBeNull();
    expect(el.style.position).toBeUndefined();
  });
});

describe("N-12 visitor: step lines", () => {
  function howItWorks(dyn: Fields) {
    const item = (n: number) => stack(`step_${n}`, [text(`dot_${n}`, String(n)), stack(`copy_${n}`, [text(`title_${n}`, `Step ${n}`)])], undefined, { direction: "horizontal" });
    return stack("how", [item(1), item(2), item(3)], dyn);
  }
  // A 32 px number circle at x 20..52 for each item; items 80 px apart.
  const boxes: Record<string, Box> = {
    how: { left: 0, top: 100, width: 300, height: 240 },
    step_1: { left: 0, top: 100, width: 300, height: 64 }, step_2: { left: 0, top: 180, width: 300, height: 64 },
    step_3: { left: 0, top: 260, width: 300, height: 64 },
    dot_1: { left: 20, top: 100, width: 32, height: 32 }, dot_2: { left: 20, top: 180, width: 32, height: 32 },
    dot_3: { left: 20, top: 260, width: 32, height: 32 },
  };

  it("draws a line in the picked theme colour from each item's first part to the next one's", async () => {
    const node = howItWorks({ steps: { colour: "success" } });
    const document = domFor(renderComponent(node, defaultFunnelDesign), boxes);
    const observed: (() => void)[] = [];
    vi.stubGlobal("ResizeObserver", class { constructor(private cb: () => void) {} observe() { observed.push(this.cb); } });
    vi.stubGlobal("window", { getComputedStyle: () => ({ position: "static" }) });
    const el = document.querySelector('[data-question-id="how"]')!;
    (await placeHooks()).decorateComponent(toPublicComponent(node), el);
    expect(el.style.position).toBe("relative");
    expect(observed).toHaveLength(1);
    observed[0]!();
    const lines = el.children.filter(child => child.hasAttribute("data-lg-step-line"));
    expect(lines).toHaveLength(2);
    expect(lines.map(line => line.getAttribute("aria-hidden"))).toEqual(["true", "true"]);
    expect(lines.map(line => (line.style as unknown as { cssText: string }).cssText)).toEqual([
      "position:absolute;margin:0;width:2px;pointer-events:none;left:35px;top:calc(32px + .375rem);height:calc(48px - .75rem);background:var(--lg-dyn-role-success)",
      "position:absolute;margin:0;width:2px;pointer-events:none;left:35px;top:calc(112px + .375rem);height:calc(48px - .75rem);background:var(--lg-dyn-role-success)",
    ]);
    observed[0]!();
    expect(el.children.filter(child => child.hasAttribute("data-lg-step-line"))).toHaveLength(2);
  });

  it("uses the theme Border colour by default and skips a hidden item", async () => {
    const node = howItWorks({ steps: {} });
    const { step_2: _hidden, ...shown } = boxes;
    const document = domFor(renderComponent(node, defaultFunnelDesign), shown);
    let draw: (() => void) | undefined;
    vi.stubGlobal("ResizeObserver", class { constructor(cb: () => void) { draw = cb; } observe() {} });
    vi.stubGlobal("window", { getComputedStyle: () => ({ position: "relative" }) });
    const el = document.querySelector('[data-question-id="how"]')!;
    (await placeHooks()).decorateComponent(toPublicComponent(node), el);
    expect(el.style.position).toBeUndefined();
    draw!();
    const lines = el.children.filter(child => child.hasAttribute("data-lg-step-line"));
    expect(lines.map(line => (line.style as unknown as { cssText: string }).cssText)).toEqual([
      "position:absolute;margin:0;width:2px;pointer-events:none;left:35px;top:calc(32px + .375rem);height:calc(128px - .75rem);background:var(--lg-dyn-role-border)",
    ]);
  });
});
