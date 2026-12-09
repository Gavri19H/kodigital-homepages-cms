import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it } from "vitest";
import { motionInspectorGroup } from "../src/admin/leadgen/dynamic/l5/motion-inspector";
import { registerDynInspectorGroup } from "../src/admin/leadgen/dynamic/slots";
import { studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { mintPublicId } from "../src/leadgen/ids";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { register } from "../src/public/leadgen/dynamic/l5";
import { MOTION_ENTERS, MOTION_LOOPS, MOTION_STARTS, projectPartMotion, validatePartMotion } from "../src/public/leadgen/dynamic/l5/motion-option";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

beforeEach(__resetDynamicRegistryForTests);
afterEach(__resetDynamicRegistryForTests);

it("accepts every entrance, start and loop combination and projects only overrides", () => {
  for (const enter of MOTION_ENTERS) {
    for (const start of MOTION_STARTS) {
      for (const loop of [undefined, ...MOTION_LOOPS]) {
        const stored = { enter, start, ...(start !== "show" && { delay_s: 0 }), ...(loop && { loop }) };
        const expected = { ...(enter !== "theme" && { enter }), ...(start !== "show" && { start }), ...(loop && { loop }) };
        expect(validatePartMotion(stored), JSON.stringify(stored)).toEqual([]);
        expect(projectPartMotion(stored)).toStrictEqual(Object.keys(expected).length ? expected : undefined);
      }
    }
  }
  expect(validatePartMotion({})).toEqual([]);
  expect(projectPartMotion({})).toBeUndefined();
});

it.each(["delay", "after_prev", "scroll"])("accepts seconds from 0 through 30 with start %s", start => {
  for (const delay_s of [0, 0.1, 1.25, 30]) {
    const stored = { start, delay_s };
    expect(validatePartMotion(stored)).toEqual([]);
    expect(projectPartMotion(stored)).toStrictEqual(delay_s === 0 ? { start } : stored);
  }
});

it("reports invalid groups, values and unknown keys at the setting that needs an edit", () => {
  for (const value of [null, undefined, false, [], "fade"]) {
    expect(validatePartMotion(value)).toMatchObject([{ path: "" }]);
    expect(projectPartMotion(value)).toBeUndefined();
  }
  for (const [path, value] of [
    // contract ENGINE-EXT L1-G4-5, L7b-20
    ["start", "after"], ["loop", "none"], ["loop", true],
    ["delay_s", "2"], ["delay_s", -0.1], ["delay_s", 30.1], ["delay_s", NaN], ["delay_s", Infinity],
    ["speed", "quick"], ["constructor", 1],
  ] as const) {
    const settings = { start: "delay", [path]: value };
    expect(validatePartMotion(settings)).toEqual([{ path, code: expect.any(String), message: expect.stringMatching(/\S/) }]);
    expect(projectPartMotion(settings)).toBeUndefined();
  }
});

it("rejects even a zero delay when the part starts on screen show, including the implicit default", () => {
  for (const value of [{ start: "show", delay_s: 0 }, { start: "show", delay_s: 2 }, { delay_s: 0 }, { delay_s: 2 }]) {
    expect(validatePartMotion(value)).toMatchObject([{ path: "delay_s", message: expect.stringContaining("After a delay") }]);
    expect(projectPartMotion(value)).toBeUndefined();
  }
});

function quoteWithParts(components: unknown[]) {
  const resolved = makeResolved([{ public_id: mintPublicId("section"), content_version: 1 }]);
  resolved.quote.public_id = mintPublicId("quote");
  resolved.funnel.public_id = mintPublicId("funnel");
  resolved.variant.public_id = mintPublicId("funnel_variant");
  resolved.sections[0]!.section.content_json = JSON.stringify({ components });
  return resolved;
}

it("loads the first-screen pack for theme-only motion and omits it for other theme groups", () => {
  registerDynamicLanes([{ register }]);
  const quote = quoteWithParts([{ type: "TextBlock", question_id: "title", props: { text: "Welcome" } }]);
  const config = buildPublicConfig(quote, getFunnelDesign());
  for (const motion of [{ screen: "slide" }, {}]) {
    expect(packsFor(config, { motion })).toEqual({ first: ["l5"], later: [] });
  }
  expect(packsFor(config, { card_look: { label: "pill" } })).toEqual({ first: [], later: [] });
  expect(packsFor(config)).toEqual({ first: [], later: [] });
});

it("renders only projected motion parts pending before hydration, including a relocated Continue button", () => {
  registerDynamicLanes([{ register }]);
  const doc = miniDocument(renderSectionComponents([
    { type: "CardPanel", question_id: "card", props: { dyn: { motion: { start: "scroll" } } }, children: [
      { type: "TextBlock", question_id: "default", props: { text: "Shown", dyn: { motion: { enter: "theme", start: "show" } } } },
      { type: "TextBlock", question_id: "invalid", props: { text: "Shown", dyn: { motion: { start: "bad" } } } },
    ] },
    { type: "ContinueButton", question_id: "next", props: { dyn: { motion: { enter: "pop", start: "delay", delay_s: 1.5 } } } },
  ], getFunnelDesign(), { headline_text: "", subheadline_text: null, continue_mode: "button", continue_placement: "below_unit" }));
  expect(doc.querySelector('.lg-continue-slot button[data-question-id="next"]')).not.toBeNull();
  expect(doc.querySelectorAll('[data-lg-motion="pending"]').map(el => el.getAttribute("data-question-id")))
    .toEqual(["card", "next"]);
  expect(doc.querySelector("[data-lg-motion-armed]")).toBeNull();
});

it("saves motion on text, image, layout and Continue parts and loads l5 for the first section", () => {
  const components = [
    { type: "CardPanel", question_id: "card", props: { dyn: { motion: { enter: "pop", start: "show" } } }, children: [
      { type: "TextBlock", question_id: "title", props: { text: "Welcome", dyn: { motion: { start: "after_prev", delay_s: 0.2 } } } },
      { type: "ImageBlock", question_id: "logo", props: { source: "auto_logo", dyn: { motion: { enter: "theme", start: "scroll" } } } },
    ] },
    { type: "ContinueButton", question_id: "next", props: { dyn: { motion: { loop: "pulse" } } } },
  ];
  expect(validateSectionContent({ components }).errors).toEqual([]);
  const config = buildPublicConfig(quoteWithParts(components), getFunnelDesign("default"));
  const parts = config.sections[0]!.components;
  expect(parts.map(part => [part.type, part.dyn?.motion])).toEqual([
    ["CardPanel", { enter: "pop" }], ["TextBlock", { start: "after_prev", delay_s: 0.2 }],
    ["ImageBlock", { start: "scroll" }], ["ContinueButton", { loop: "pulse" }],
  ]);
  for (const part of parts) expect(part.props).not.toHaveProperty("dyn");
  expect(packsFor(config).first).toContain("l5");

  const bad = { type: "TextBlock", question_id: "title", props: { dyn: { motion: { start: "show", delay_s: 3 } } } };
  expect(validateSectionContent({ components: [bad] }).errors).toMatchObject([{ path: "components[0].props.dyn.motion.delay_s" }]);
});

it("keeps a section with no dynamic options byte-identical across registration and omits default motion", () => {
  registerDynamicLanes([]);
  const text = { type: "TextBlock", question_id: "title", props: { text: "Welcome" } };
  const card = { type: "CardPanel", question_id: "card", children: [text] };
  const resolved = quoteWithParts([card]);
  const project = () => buildPublicConfig(resolved, getFunnelDesign("default"));
  const original = JSON.stringify(project());
  register();
  expect(JSON.stringify(project())).toBe(original);
  const dyn = { motion: { enter: "theme", start: "show" } };
  resolved.sections[0]!.section.content_json = JSON.stringify({
    components: [{ ...card, props: { dyn }, children: [{ ...text, props: { ...text.props, dyn } }] }],
  });
  const config = project();
  expect(JSON.stringify(config)).toBe(original);
  expect(packsFor(config)).toEqual({ first: [], later: [] });
});

function labeledControl(root: MiniNode, label: string): MiniNode {
  const id = root.querySelectorAll("label[for]").find(el => el.textContent === label)?.getAttribute("for");
  const control = id && root.querySelector("#" + id);
  if (!control) throw new Error("Missing control labeled " + label);
  return control;
}

function openMotionInspector(withCountUp: boolean) {
  if (withCountUp) {
    registerDynInspectorGroup({
      lane: "l3", key: "count_up", title: "Number", target: { kind: "component", forTypes: ["TextBlock"] }, tab: "motion",
      html: () => '<label>Count up from<input type="number" value="150"></label>', script: "",
    });
  }
  registerDynamicLanes([{ register }]);
  const panels = studioDynInspectorPanels();
  expect(panels.tabs).toContainEqual({ key: "motion", label: "Motion" });
  const document = miniDocument(`<aside id="lg-studio-inspector">${panels.motion}</aside>`);
  const root = document.querySelector('[data-dyn-group="motion"][data-dyn-target="component"][data-dyn-types="*"]')!;
  const countUp = document.querySelector('[data-dyn-group="count_up"]');
  const binding = runInNewContext(studioDynClient()!.script + "\nwindow.__LG_STUDIO_DYN__._groups.motion", { document, window: {} }) as {
    populate(node: object, root: MiniNode): void;
    collect(node: object, root: MiniNode): void;
  };
  const slot = root.querySelector("[data-l5-countup-slot]")!;
  if (withCountUp) {
    expect(countUp).not.toBeNull();
    expect(countUp!.parentNode).toBe(slot);
    expect(document.querySelectorAll('[data-dyn-group="count_up"]')).toHaveLength(1);
  } else {
    expect(slot.children).toHaveLength(0);
  }
  return { root, binding, enter: labeledControl(root, "Enter"), starts: labeledControl(root, "Starts"), delay: labeledControl(root, "Delay (seconds)") };
}

it("renders the named Motion choices and delay bounds using an ES5 studio script", () => {
  const { root, enter, starts, delay } = openMotionInspector(false);
  expect(motionInspectorGroup.script).not.toMatch(/=>|`|\b(?:const|let|async|await)\b/);
  expect([enter.tagName, starts.tagName]).toEqual(["SELECT", "SELECT"]);
  const choices = (select: MiniNode) => select.querySelectorAll("option").map(option => [option.value, option.textContent]);
  expect(choices(enter)).toEqual([["theme", "Follow theme (fade up)"], ["fade", "Fade"], ["slide", "Slide"], ["pop", "Pop"], ["none", "None"]]);
  expect(choices(starts)).toEqual([
    ["show", "When the screen shows"], ["delay", "After a delay"], ["after_prev", "After the part before it"], ["scroll", "When scrolled into view"],
  ]);
  expect(["type", "min", "max", "step"].map(key => delay.getAttribute(key))).toEqual(["number", "0", "30", "0.1"]);
  const fieldset = root.querySelector("fieldset")!;
  expect(fieldset.querySelector("legend")!.textContent).toBe("Loop");
  expect(fieldset.querySelectorAll(".lg-l5-segments label")).toHaveLength(4);
  expect(fieldset.querySelectorAll("label").map(label => [label.querySelector('input[type="radio"]')!.value, label.textContent.trim()]))
    .toEqual([["none", "None"], ["pulse", "Pulse"], ["shine", "Shine"], ["float", "Float"]]);
});

it.each([false, true])("round-trips edits and restores defaults with an L3 Count up block present = %s", withCountUp => {
  const { root, binding, enter, starts, delay } = openMotionInspector(withCountUp);
  const radios = root.querySelectorAll('fieldset input[type="radio"]');
  const countUp = { from: 150, seconds: 2 };
  const motion = { enter: "slide", start: "after_prev", delay_s: 1.5, loop: "float" };
  const saved = { type: "TextBlock", props: { text: "Welcome", dyn: { count_up: countUp, motion } } };
  binding.populate(saved, root);
  expect([enter.value, starts.value, delay.value, delay.disabled]).toEqual(["slide", "after_prev", "1.5", false]);
  expect(radios.filter(radio => radio.checked).map(radio => radio.value)).toEqual(["float"]);
  const edited = { type: "TextBlock", props: { text: "Welcome", dyn: { count_up: countUp } } };
  binding.collect(edited, root);
  expect(edited).toEqual(saved);

  enter.value = "theme";
  for (const radio of radios) radio.checked = radio.value === "none";
  for (const start of MOTION_STARTS) {
    starts.value = start;
    starts.fire("change");
    expect(delay.disabled).toBe(start === "show");
    if (start !== "show") delay.value = "1.5";
    binding.collect(edited, root);
    expect(edited.props.dyn).toEqual(start === "show" ? { count_up: countUp } : { count_up: countUp, motion: { start, delay_s: 1.5 } });
  }
  delay.value = "0";
  binding.collect(edited, root);
  expect(edited.props.dyn).toEqual({ count_up: countUp, motion: { start: "scroll" } });
  const untouched = { type: "ContinueButton" };
  binding.populate(untouched, root);
  expect([enter.value, starts.value, delay.value, delay.disabled]).toEqual(["theme", "show", "0", true]);
  expect(radios.filter(radio => radio.checked).map(radio => radio.value)).toEqual(["none"]);
  binding.collect(untouched, root);
  expect(untouched).toStrictEqual({ type: "ContinueButton" });
  enter.value = "fade";
  binding.collect(untouched, root);
  expect(untouched).toEqual({ type: "ContinueButton", props: { dyn: { motion: { enter: "fade" } } } });
});
