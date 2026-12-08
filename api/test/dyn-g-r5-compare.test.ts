// Round 3 follow-up R5, N-12: Compare slider chips (up to three per side, live
// screen 29 ExpectedResultsStep.tsx:149-155 / 180-186: weight, BMI, energy) and
// the dark gradient behind the text (ExpectedResultsStep.tsx:140), drawn in
// theme colours. Save gate, Studio, and the built l3-compare pack on the server markup.
import { createContext, runInContext, runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const left = "2026/12/07/now-40s.webp";
const right = "2026/12/07/goal-40s.webp";

function image(compare?: Record<string, unknown>): LeadgenComponentNode {
  return {
    type: "ImageBlock", question_id: "transformation",
    props: { source: "media", logoMediaId: left, alt: "Before", ...(compare ? { dyn: { compare } } : {}) },
  } as unknown as LeadgenComponentNode;
}

const live = {
  right, left_caption: "NOW", left_label: "{{v:w}}", right_caption: "GOAL", right_label: "{{v:g}}",
  left_chips: ["⚖️ {{v:w}}", "📊 {{v:b}}", "⚡ Low"],
  right_chips: ["⚖️ {{v:g}}", "⚡ High"],
  gradient: true,
  spans: { w: { var: "answer:current_weight" }, g: { var: "answer:goal_weight" }, b: { var: "calc:bmi" } },
};

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

const errorsFor = (compare: Record<string, unknown>) => validateSectionContent({ components: [image(compare)] }).errors;

describe("N-12 Compare chips and gradient: save gate", () => {
  it("publishes up to three chips per side with their variables and the gradient switch", () => {
    expect(errorsFor(live)).toEqual([]);
    expect(toPublicComponent(image(live)).dyn?.compare).toStrictEqual(live);
  });

  it("rejects a fourth chip, a long chip, a non-text chip, a chip variable not used and a non-boolean gradient", () => {
    const path = (key: string) => expect.objectContaining({ path: expect.stringMatching(new RegExp(`compare\\.${key}`)) });
    expect(errorsFor({ right, left_chips: ["a", "b", "c", "d"] })).toContainEqual(path("left_chips"));
    expect(errorsFor({ right, right_chips: ["x".repeat(41)] })).toContainEqual(path("right_chips"));
    expect(errorsFor({ right, right_chips: [3] })).toContainEqual(path("right_chips"));
    expect(errorsFor({ right, left_chips: ["a"], spans: { z: { var: "answer:goal_weight" } } })).toContainEqual(path("spans.z"));
    expect(errorsFor({ right, gradient: "yes" })).toContainEqual(path("gradient"));
    // Off and empty publish nothing.
    expect(toPublicComponent(image({ right, gradient: false, left_chips: [] })).dyn?.compare).toStrictEqual({ right });
  });
});

type Handlers = { populate(node: LeadgenComponentNode, root: MiniNode): void; collect(node: LeadgenComponentNode, root: MiniNode): void };

describe("N-12 Compare chips and gradient: Studio", () => {
  it("offers three chip fields per side with + Variable and a gradient switch, and round-trips them", () => {
    const group = dynInspectorGroups().find(entry => entry.lane === "l3" && entry.key === "compare")!;
    expect(/^[\x00-\x7f]*$/.test(group.script + group.html())).toBe(true);
    const document = miniDocument(`<body><div data-dyn-group="compare">${group.html()}</div></body>`);
    const root = document.querySelector('[data-dyn-group="compare"]')!;
    let handlers: Handlers | undefined;
    runInNewContext(group.script, {
      document, Event, openMediaPicker: () => {},
      window: { __LG_STUDIO_DYN__: { group(_key: string, h: Handlers) { handlers = h; } } },
    });
    for (const side of ["left", "right"]) {
      for (const n of [1, 2, 3]) {
        const id = `lg-l3-compare-${side}-chip-${n}`;
        const input = root.querySelector("#" + id)!;
        expect(input.getAttribute("maxlength")).toBe("40");
        expect(root.querySelector(`label[for="${id}"]`)!.textContent).toBe(`${side === "left" ? "Left" : "Right"} chip ${n}`);
        expect(root.querySelector(`[data-dyn-var-target="${id}"]`)).toBeTruthy();
      }
    }
    const node = image(live);
    handlers!.populate(node, root);
    const gradient = root.querySelector("#lg-l3-compare-gradient")!;
    expect(gradient.checked).toBe(true);
    expect(root.querySelector("#lg-l3-compare-left-chip-3")!.value).toBe("⚡ Low");
    expect(root.querySelector("#lg-l3-compare-right-chip-3")!.value).toBe("");
    handlers!.collect(node, root);
    expect((node.props as { dyn: { compare: unknown } }).dyn.compare).toEqual(live);

    // Clearing a middle chip keeps the others in order; switching the gradient off removes it.
    root.querySelector("#lg-l3-compare-left-chip-2")!.value = "";
    gradient.checked = false;
    handlers!.collect(node, root);
    const saved = (node.props as { dyn: { compare: Record<string, unknown> } }).dyn.compare;
    expect(saved.left_chips).toEqual(["⚖️ {{v:w}}", "⚡ Low"]);
    expect(saved.gradient).toBeUndefined();
    expect(saved.spans).toEqual({ w: live.spans.w, g: live.spans.g });
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  });
});

function visitor(node: LeadgenComponentNode, values: Record<string, unknown>) {
  const markup = renderSectionComponents([node], getFunnelDesign());
  const document = miniDocument(`<html><head></head><body><section>${markup}</section></body></html>`);
  for (const el of document.root.all()) {
    Object.assign(el, { setPointerCapture() {}, focus() {} });
  }
  const hooks: { decorateComponent?(c: unknown, el: MiniNode): void; answer?(k: string, v: unknown): void }[] = [];
  const window = { __LG_DYN__: { register: (_lane: string, h: (typeof hooks)[number]) => hooks.push(h), vars: (ref: string) => values[ref] } };
  const sandbox = createContext({ window, document, CSS: { escape: String }, HTMLElement: MiniNode, Element: MiniNode });
  runInContext(LG_DYN_PACKS["l3-compare"]!.js, sandbox);
  const host = document.querySelector(".lg-image-block")!;
  const component = toPublicComponent(node);
  for (const h of hooks) h.decorateComponent?.(component, host);
  return { document, host, hooks };
}

describe("N-12 visitor: chips and gradient over the Compare slider", () => {
  it("draws each side's chips at the bottom and the dark gradient under the text, in theme colours", () => {
    const values: Record<string, unknown> = { "answer:current_weight": "80 kg", "answer:goal_weight": "65 kg", "calc:bmi": "27.1" };
    const { document, host, hooks } = visitor(image(live), values);
    const box = host.querySelector("[data-lg-compare]")!;
    const chips = (side: string) => (box.querySelector(`[data-lg-compare-chips="${side}"]`)?.children ?? []).map(chip => chip.textContent);
    expect(chips("left")).toEqual(["⚖️ 80 kg", "📊 27.1", "⚡ Low"]);
    expect(chips("right")).toEqual(["⚖️ 65 kg", "⚡ High"]);
    // The gradient sits over both pictures and under the labels, chips and handle.
    const layers = box.children.map(child => child.tagName === "IMG" ? "img" : [...child.attrs.keys()].find(k => k.startsWith("data-lg-compare")));
    expect(layers).toEqual(["img", "img", "data-lg-compare-shade", "data-lg-compare-label", "data-lg-compare-chips",
      "data-lg-compare-label", "data-lg-compare-chips", "data-lg-compare-handle"]);
    const css = document.getElementById("lg-l3-compare")!.textContent;
    expect(css).toContain("[data-lg-compare-shade]{position:absolute;inset:0;pointer-events:none;background:linear-gradient(180deg,"
      + "color-mix(in srgb,var(--lg-dyn-role-text_primary,#000) 45%,transparent),transparent 35%,transparent 65%,"
      + "color-mix(in srgb,var(--lg-dyn-role-text_primary,#000) 45%,transparent))}");
    expect(css).toMatch(/\[data-lg-compare-chips\]>span\{[^}]*background:color-mix\(in srgb,var\(--lg-dyn-role-text_primary,#000\) 30%,transparent\)/);
    expect(css).toMatch(/\[data-lg-compare-chips=right\]\{[^}]*right:/);
    // Theme colours only: no hard-coded black glass.
    expect(css).not.toContain("rgba(");

    // Chips refill when a value arrives.
    values["answer:current_weight"] = "77 kg";
    for (const h of hooks) h.answer?.("current_weight", 77);
    expect(chips("left")[0]).toBe("⚖️ 77 kg");
  });

  it("adds no chip row and no gradient to a comparison without them", () => {
    const { host } = visitor(image({ right, left_label: "Now" }), {});
    const box = host.querySelector("[data-lg-compare]")!;
    expect(box.querySelector("[data-lg-compare-chips]")).toBeNull();
    expect(box.querySelector("[data-lg-compare-shade]")).toBeNull();
    expect(box.children.map(child => child.tagName)).toEqual(["IMG", "IMG", "DIV", "DIV"]);
  });
});
