import { runInNewContext, Script } from "node:vm";
import { afterEach, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { VAR_PICKER_SCRIPT } from "../src/admin/leadgen/dynamic/var-picker";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderImageBlock } from "../src/public/leadgen/components/presets";
import { toPublicComponent, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { CompareOptions, MediaOptions } from "../src/public/leadgen/dynamic/l3/options";
import { fillSpans } from "../src/public/leadgen/dynamic/shared/variables";
import { MEDIA_PENDING_REF, mediaUrl } from "../src/public/view-models/media-url";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, page } from "./helpers/x06-a2-sqlite";

beforeAll(ensureDynamicRegistered);
afterEach(() => vi.unstubAllGlobals());

const leftPicture = "2026/12/07/now-40s.webp";
const rightPicture = "2026/12/07/goal-40s.webp";
const comparison: CompareOptions = {
  right: rightPicture, start: 36,
  left_caption: "NOW", left_label: "{{v:current}} kg",
  right_caption: "GOAL", right_label: "{{v:goal}} kg",
  spans: { current: { var: "answer:current_weight" }, goal: { var: "answer:goal_weight", format: "number" } },
};

function imageBlock(compare?: CompareOptions, media?: MediaOptions) {
  const dyn = { ...(compare && { compare }), ...(media && { media }) };
  return {
    type: "ImageBlock" as const, question_id: "transformation",
    props: { source: "media", logoMediaId: leftPicture, alt: "Before", ...(compare || media ? { dyn } : {}) },
  };
}

type Binding = {
  populate(node: LeadgenComponentNode, root: MiniNode): void;
  collect(node: LeadgenComponentNode, root: MiniNode): void;
};

function inspector(node: LeadgenComponentNode) {
  const group = dynInspectorGroups().find(group => group.key === "compare")!;
  const document = miniDocument(`<body><div data-dyn-group="compare">${group.html()}</div></body>`);
  const root = document.querySelector('[data-dyn-group="compare"]')!;
  const register = vi.fn<(key: string, impl: Binding) => void>();
  const openMediaPicker = vi.fn<(target: { input: MiniNode; onpick(): void }) => void>();
  runInNewContext(group.script, { document, window: { __LG_STUDIO_DYN__: { group: register } }, openMediaPicker, Event });
  const [key, binding] = register.mock.calls[0]!;
  expect(key).toBe("compare");
  binding.populate(node, root);
  function field(name: string): MiniNode {
    const label = root.querySelectorAll("label").find(label => label.textContent.trim() === name)!;
    return label.querySelector("input") ?? root.querySelector("#" + label.getAttribute("for"))!;
  }
  function select(name: "Single" | "Compare (drag)") {
    field("Single").checked = name === "Single";
    field("Compare (drag)").checked = name === "Compare (drag)";
    field(name).fire("change");
  }
  function collect() { binding.collect(node, root); }
  root.addEventListener("input", collect);
  root.addEventListener("change", collect);
  return { group, root, openMediaPicker, field, select, collect };
}

describe("ImageBlock Compare inspector", () => {
  it("serves the studio picker with a + Variable button after each compare caption and label", async () => {
    const db = createDb();
    onTestFinished(() => db.close());
    const document = miniDocument(await page(db, "/admin/leadgen/sections/new?inspector=1"));
    const root = document.querySelector('[data-dyn-group="compare"]')!;
    const buttons = root.querySelectorAll("button[data-dyn-var-target]");
    // R5 N-12: three chips per side follow the captions and labels.
    const labels = ["Left caption", "Left label", "Right caption", "Right label",
      ...["Left", "Right"].flatMap(side => [1, 2, 3].map(n => `${side} chip ${n}`))];
    expect(buttons).toHaveLength(labels.length);
    for (const [i, button] of buttons.entries()) {
      const id = button.getAttribute("data-dyn-var-target")!;
      const inputs = document.querySelectorAll(`input[id="${id}"]`);
      expect(inputs).toHaveLength(1);
      const input = inputs[0]!;
      const siblings = input.parentNode!.children;
      expect(root.querySelector(`label[for="${id}"]`)?.textContent).toBe(labels[i]);
      expect(siblings[siblings.indexOf(input) + 1]).toBe(button);
      expect(button.textContent).toBe("+ Variable");
      expect(button.hasAttribute("data-quote-id")).toBe(false);
    }
    const script = document.querySelectorAll("script").map(el => el.textContent).find(text => text.includes(VAR_PICKER_SCRIPT));
    expect(script).toBeDefined();
    expect(script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`/);
    expect(() => new Script(script!)).not.toThrow();
  });

  it("collects the picked caption span on input alongside the saved label spans", () => {
    const node = imageBlock(structuredClone(comparison));
    const { field } = inspector(node);
    const caption = field("Right caption");
    const picked = { s1: { var: "answer:goal_date" } };
    caption.value = "GOAL by {{v:s1}}";
    caption.setAttribute("data-dyn-spans", JSON.stringify(picked));
    caption.fire("input");
    expect(node.props.dyn?.compare).toEqual({
      ...comparison, right_caption: "GOAL by {{v:s1}}", spans: { ...comparison.spans, ...picked },
    });
  });

  it("opens the studio media picker and records the chosen storage key", () => {
    const node = imageBlock();
    const { group, root, openMediaPicker, field, select, collect } = inspector(node);
    expect(group).toMatchObject({ lane: "l3", tab: "content", title: "Compare", target: { kind: "component", forTypes: ["ImageBlock"] } });
    expect(group.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`/);
    expect(field("Single").checked).toBe(true);
    collect();
    expect(node.props).not.toHaveProperty("dyn");
    select("Compare (drag)");
    const file = field("Right picture");
    expect(file.hasAttribute("readonly")).toBe(true);
    const start = field("Handle starts at (%)");
    expect([start.getAttribute("type"), start.value]).toEqual(["number", "50"]);
    const choose = root.querySelectorAll("button").filter(button => button.textContent.trim() === "Choose right picture");
    expect(choose).toHaveLength(1);
    (choose[0] as MiniNode & { onclick(): void }).onclick();
    const [target] = openMediaPicker.mock.calls[0]!;
    expect(target.input).toBe(file);
    Object.assign(file, { dispatchEvent(event: Event) {
      expect(event.bubbles).toBe(true);
      file.fire(event.type);
    } });
    target.input.value = rightPicture;
    target.onpick();
    expect(node.props.dyn?.compare?.right).toBe(rightPicture);
    expect(validateSectionContent({ components: [node] })).toMatchObject({ ok: true, errors: [] });
  });

  it("round-trips both captions, labels, the start and stored variable references", () => {
    const node = imageBlock(structuredClone(comparison));
    const original = structuredClone(node);
    const { field, collect } = inspector(node);
    expect(field("Compare (drag)").checked).toBe(true);
    expect(field("Right picture").value).toBe(rightPicture);
    expect(field("Handle starts at (%)").value).toBe("36");
    expect(["Left caption", "Left label", "Right caption", "Right label"].map(name => field(name).value))
      .toEqual(["NOW", "{{v:current}} kg", "GOAL", "{{v:goal}} kg"]);
    for (const [name, key] of [["Left label", "current"], ["Right label", "goal"]] as const) {
      expect(JSON.parse(field(name).getAttribute("data-dyn-spans")!)[key]).toEqual(comparison.spans![key]);
    }
    collect();
    expect(JSON.parse(JSON.stringify(node))).toEqual(original);
    const left = field("Left label");
    left.value = "Current {{v:new_weight}}";
    left.setAttribute("data-dyn-spans", JSON.stringify({ new_weight: { var: "calc:display_weight" } }));
    collect();
    expect(node.props.dyn?.compare).toEqual({
      ...comparison, left_label: left.value, spans: { goal: comparison.spans!.goal, new_weight: { var: "calc:display_weight" } },
    });
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  });

  it("keeps independent variable picks when two fields use the same local token", () => {
    const node = imageBlock({ right: rightPicture });
    const { field, collect } = inspector(node);
    for (const [name, variable] of [["Left label", "answer:current_weight"], ["Right label", "answer:goal_weight"]] as const) {
      field(name).value = "{{v:s1}} kg";
      field(name).setAttribute("data-dyn-spans", JSON.stringify({ s1: { var: variable } }));
      collect();
    }
    collect();
    const saved = node.props.dyn!.compare!;
    const weights: Record<string, number> = { "answer:current_weight": 80, "answer:goal_weight": 65 };
    expect([saved.left_label, saved.right_label].map(text => fillSpans(text!, saved.spans!, ref => weights[ref])))
      .toEqual(["80 kg", "65 kg"]);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  });

  it("retains a copied label's binding when a later picker reuses its token", () => {
    const node = imageBlock({ right: rightPicture, left_label: "{{v:s1}}", spans: { s1: { var: "answer:current_weight" } } });
    const { field, collect } = inspector(node);
    field("Right label").value = field("Left label").value;
    collect();
    field("Left label").value = "";
    collect();
    const caption = field("Left caption");
    caption.value = "{{v:s1}}";
    caption.setAttribute("data-dyn-spans", JSON.stringify({ s1: { var: "calc:next" } }));
    collect();
    const saved = node.props.dyn!.compare!;
    expect(fillSpans(saved.right_label!, saved.spans!, ref => ref)).toBe("answer:current_weight");
    expect(fillSpans(saved.left_caption!, saved.spans!, ref => ref)).toBe("calc:next");
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  });

  it("retains stored caption line breaks when the operator edits the starting position", () => {
    const original = "Now\r\nat {{v:current}} kg";
    const node = imageBlock({ ...comparison, left_caption: original });
    const { field, collect } = inspector(node);
    const caption = field("Left caption");
    // Native single-line text inputs strip CR and LF on assignment.
    caption.value = caption.value.replace(/[\r\n]/g, "");
    field("Handle starts at (%)").value = "67";
    collect();
    expect(node.props.dyn!.compare).toMatchObject({ left_caption: original, start: 67 });
    caption.value = "Today";
    collect();
    expect(node.props.dyn!.compare!.left_caption).toBe("Today");
  });

  it("removes only compare on Single and rejects a video comparison at the real save gate", () => {
    const node = imageBlock(structuredClone(comparison), { kind: "moving" });
    const { select } = inspector(node);
    expect(validateSectionContent({ components: [node] }).ok).toBe(true);
    select("Single");
    expect(node.props.dyn).toEqual({ media: { kind: "moving" } });
    const video = imageBlock(comparison, { kind: "video", video: "2026/12/07/clip.webm" });
    const result = validateSectionContent({ components: [video] });
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual(expect.objectContaining({ path: "components[0].props.dyn.compare" }));
  });
});

type Rect = { left: number; width: number };
type VisitorHooks = {
  decorateComponent(comp: PublicSectionComponent, el: MiniNode): void;
  answer(key: string, value: unknown): void;
};
// The browser module is checked by tsconfig.runtime, the test by the Worker project.
const { compareHooks, clampPos, posFromPointer } = await vi.importActual<{
  compareHooks: VisitorHooks; clampPos(x: number): number; posFromPointer(clientX: number, rect: Rect): number;
}>("../src/public/leadgen/dynamic/l3/client/compare");
const { partHooks } = await vi.importActual<{ partHooks: Partial<VisitorHooks>[] }>("../src/public/leadgen/dynamic/l3/client/parts");

function visitor(...nodes: LeadgenComponentNode[]) {
  const images = nodes.map(node => renderImageBlock(node, defaultFunnelDesign)).join("");
  const document = miniDocument(`<html><head></head><body>${images}</body></html>`);
  const values: Record<string, unknown> = {};
  vi.stubGlobal("document", document);
  vi.stubGlobal("window", { __LG_DYN__: { vars: (ref: string) => values[ref] } });
  const hosts = document.querySelectorAll(".lg-image-block");
  function decorate() {
    nodes.forEach((node, i) => {
      const component = toPublicComponent(node);
      for (const hooks of [...partHooks, compareHooks]) hooks.decorateComponent?.(component, hosts[i]!);
    });
  }
  return { document, values, hosts, decorate };
}

describe("visitor picture comparison", () => {
  it("registers Compare from its own l3-compare pack", async () => {
    const register = vi.fn();
    vi.stubGlobal("window", { __LG_DYN__: { register } });
    await vi.importActual("../src/public/leadgen/dynamic/l3/client/pack-compare");
    expect(register).toHaveBeenCalledWith("l3", compareHooks);
  });

  it("bounds the handle and resolves pointer positions relative to the image box", () => {
    for (const percent of [-21, 0, 5, 5.7, 35.25, 50, 90, 95, 120]) {
      const expected = Math.min(95, Math.max(5, percent));
      expect(clampPos(percent)).toBe(expected);
      for (const rect of [{ left: 47, width: 315 }, { left: -18.5, width: 758.25 }]) {
        const x = rect.left + rect.width * percent / 100;
        expect(posFromPointer(x, rect)).toBeCloseTo(expected, 7);
      }
    }
  });

  it("leaves single pictures as the preset rendered them, and draws nothing for a missing left picture", () => {
    const missing = imageBlock(comparison);
    missing.props.logoMediaId = MEDIA_PENDING_REF;
    expect(renderImageBlock(missing, defaultFunnelDesign), "contract O28").toBe("");
    const { document, decorate } = visitor(imageBlock());
    const before = document.root.innerHTML;
    decorate();
    expect(document.root.innerHTML).toBe(before);
  });

  it("shows a variable-only label when its value arrives and clears it when removed", () => {
    const { hosts, decorate, values } = visitor(imageBlock({
      right: rightPicture, left_label: "{{v:weight}}", spans: { weight: { var: "answer:current_weight" } },
    }));
    decorate();
    const label = hosts[0]!.querySelector('[data-lg-compare-label="left"]')!;
    expect(label.textContent).toBe("");
    expect(hosts[0]!.querySelector('[data-lg-compare-label="right"]')?.textContent ?? "").toBe("");
    values["answer:current_weight"] = 0;
    compareHooks.answer("current_weight", 0);
    expect(label.textContent).toBe("0");
    delete values["answer:current_weight"];
    compareHooks.answer("current_weight", undefined);
    expect(label.textContent).toBe("");
  });

  it("inherits the card's font size for both captions and labels", () => {
    const { document, hosts, decorate } = visitor(imageBlock(comparison));
    decorate();
    const { visible } = visiblePage(document.head!.textContent, hosts[0]!.innerHTML);
    const lines = visible.filter(el => el.tag === "small" || el.tag === "strong");
    expect(lines).toHaveLength(4);
    for (const line of lines) expect(line.style.get("font-size")?.value).toBe("inherit");
  });

  it("layers the picked file over the original responsive image and re-fills every label on answer", () => {
    const options = {
      ...comparison, left_caption: "{{v:now}}", right_caption: "{{v:later}}",
      spans: { ...comparison.spans, now: { var: "ready:now" }, later: { var: "calc:later" } },
    };
    const { document, hosts, decorate, values } = visitor(imageBlock(), imageBlock(options),
      imageBlock({ ...options, start: undefined }, { kind: "moving" }));
    const [single, still, moving] = hosts as [MiniNode, MiniNode, MiniNode];
    const singleHtml = single.innerHTML;
    const original = still.querySelector("img")!;
    const src = original.getAttribute("src")!;
    const srcset = original.getAttribute("srcset");
    Object.assign(values, { "answer:current_weight": 80, "answer:goal_weight": 65, "ready:now": "NOW", "calc:later": "GOAL" });
    // R5: Compare has its own pack (l3-compare); the l3 part hooks no longer carry it.
    expect(partHooks).not.toContain(compareHooks);
    decorate();
    decorate();
    expect(single.innerHTML).toBe(singleHtml);
    expect(document.querySelectorAll("style#lg-l3-compare")).toHaveLength(1);
    expect(still.querySelector("img")).toBe(original);
    expect(original.getAttribute("srcset")).toBe(srcset);
    const leftPath = mediaUrl(leftPicture)!;
    expect(src).toMatch(/^\/cdn-cgi\/image\//);
    const rightWithTransform = src.slice(0, -leftPath.length) + mediaUrl(rightPicture);
    expect(still.querySelectorAll("img").map(img => img.getAttribute("src"))).toEqual([src, rightWithTransform]);
    expect(moving.querySelectorAll("img").map(img => img.getAttribute("src"))).toEqual([leftPath, mediaUrl(rightPicture)]);
    expect(moving.querySelector("[data-lg-compare-handle]")!.getAttribute("aria-valuenow")).toBe("50");

    function expectLabels(current: number, goal: number, now: string, later: string) {
      for (const host of [still, moving]) {
        const left = host.querySelector('[data-lg-compare-label="left"]')!.textContent;
        const right = host.querySelector('[data-lg-compare-label="right"]')!.textContent;
        expect(left).toContain(now);
        expect(left).toContain(current + " kg");
        expect(right).toContain(later);
        expect(right).toContain(goal + " kg");
      }
    }
    expectLabels(80, 65, "NOW", "GOAL");
    Object.assign(values, { "answer:current_weight": 77, "answer:goal_weight": 62, "ready:now": "Today", "calc:later": "Next" });
    compareHooks.answer("current_weight", 77);
    expectLabels(77, 62, "Today", "Next");
  });

  it("updates the clip and accessible slider together during a captured drag and keyboard input", () => {
    const { hosts, decorate } = visitor(imageBlock(comparison));
    decorate();
    const box = hosts[0]!.querySelector("[data-lg-compare]")!;
    const right = box.querySelectorAll("img")[1]!;
    const handle = box.querySelector("[data-lg-compare-handle]")!;
    for (const [key, value] of Object.entries({
      role: "slider", tabindex: "0", "aria-label": "Compare pictures", "aria-valuemin": "0", "aria-valuemax": "100",
    })) expect(handle.getAttribute(key)).toBe(value);
    const setPointerCapture = vi.fn();
    Object.assign(box, { setPointerCapture, getBoundingClientRect: () => ({ left: 42, width: 200 }) });
    function pointer(type: string, x: number) {
      const event = { type, pointerId: 9, clientX: x, button: 0, isPrimary: true };
      box.fire(type, event);
    }
    function expectPosition(percent: number) {
      expect(handle.getAttribute("aria-valuenow")).toBe(String(Math.round(percent)));
      expect(handle.style.left).toBe(percent + "%");
      expect(right.style.clipPath).toBe("inset(0 0 0 " + percent + "%)");
    }
    expectPosition(36);
    pointer("pointerdown", 103.5);
    expect(setPointerCapture).toHaveBeenCalledWith(9);
    expectPosition(30.75);
    pointer("pointermove", 400);
    expectPosition(95);
    pointer("pointerup", 400);
    pointer("pointermove", 20);
    expectPosition(95);
    expect(handle.fire("keydown", { key: "ArrowLeft" }).defaultPrevented).toBe(true);
    expectPosition(90);
    handle.fire("keydown", { key: "ArrowRight" });
    expectPosition(95);
    pointer("pointerdown", 20);
    expectPosition(5);
    pointer("pointercancel", 20);
    pointer("pointermove", 200);
    expectPosition(5);
  });
});
