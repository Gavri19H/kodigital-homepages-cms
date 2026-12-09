import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { std } from "../src/admin/leadgen/inspector/engine";
import { MOTION_ABSENT_OPTION, MOTION_VALUE_MAP } from "../src/admin/leadgen/inspector/widgets/timeline";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { register } from "../src/public/leadgen/dynamic/l5";
import { motionOptionGroup } from "../src/public/leadgen/dynamic/l5/motion-option";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

beforeAll(() => registerDynamicLanes([{ register }]));
afterAll(__resetDynamicRegistryForTests);

type Motion = Record<string, unknown>;
const button = (motion: Motion) => ({
  type: "ContinueButton" as const, question_id: "next", props: { dyn: { motion } },
});

interface StudioGroup {
  populate(node: LeadgenComponentNode, root: MiniNode): void;
  collect(node: LeadgenComponentNode, root: MiniNode): void;
}

function openMotion(node: LeadgenComponentNode) {
  const document = miniDocument(studioDynInspectorPanels().motion);
  const groups = runInNewContext(studioDynClient()!.script + "\nwindow.__LG_STUDIO_DYN__._groups", {
    document, window: {},
  }) as { motion: StudioGroup; motion_timeline: StudioGroup };
  const root = document.querySelector('[data-dyn-group="motion"]')!;
  groups.motion.populate(node, root);
  return {
    enter: root.querySelector("#lg-l5-motion-enter")!,
    start: root.querySelector("#lg-l5-motion-start")!,
    delay: root.querySelector("#lg-l5-motion-delay")!,
    loops: root.querySelectorAll('input[name="lg-l5-motion-loop"]'),
    collect: (scratch = node) => groups.motion.collect(scratch, root),
    collectStrip: () => groups.motion_timeline.collect(node, document.querySelector('[data-dyn-group="motion_timeline"]')!),
  };
}

const animation = CATALOGUE.find(entry => entry.id === "part-button")!.controls.filter(c => c.tab === "Animation");
it.each([
  { label: "How it appears", group: "appear", key: "enter", stored: ["none", "slide", "pop"] },
  { label: "Starts", group: "starts", key: "start", stored: ["after_prev", "scroll"] },
  { label: "Keeps drawing attention", group: "attention", key: "loop", stored: ["pulse", "shine", "float"] },
] as const)("maps the catalogue choices for $label to validated part motion", ({ label, group, key, stored }) => {
  const labels = animation.find(c => c.label === label)!.options!.map(option => option.label);
  const absent = MOTION_ABSENT_OPTION[group];
  expect(labels[0]).toBe(absent);
  const map = MOTION_VALUE_MAP[group];
  expect(map.map(entry => entry.option)).toEqual(labels.filter(option => option !== absent && option !== "Fade up"));
  expect(map.map(entry => entry.stored)).toEqual(stored);
  for (const entry of map) {
    const node = button({ [key]: entry.stored });
    expect(motionOptionGroup.validate(node.props.dyn.motion, node)).toEqual([]);
  }
  expect(motionOptionGroup.validate({}, button({}))).toEqual([]);
});

it("leaves the catalogue's Fade up unmapped while the part supports only an opacity fade", () => {
  expect(animation.find(c => c.label === "How it appears")!.options!.map(option => option.label)).toContain("Fade up");
  expect(motionOptionGroup.validate({ enter: "fade_up" }, button({}))).toMatchObject([{ path: "enter" }]);
  expect(MOTION_VALUE_MAP.appear.some(entry => entry.option === "Fade up" || entry.stored === "fade")).toBe(false);
});

it.each([
  button({ turns: "glow" }),
  { type: "Spacer", question_id: "divider", props: { variant: "line", dyn: { motion: { line_draws: "left" } } } },
  { type: "QuestionGrid", question_id: "group", props: { dyn: { motion: { hidden_question_appears: "slide_down" } } } },
  { type: "ImageBlock", question_id: "photo", props: { dyn: { motion: { picture_motion: "slow_zoom" } } } },
] as const)("keeps the stored $type animation when Enter changes to Pop", node => {
  const expected = { ...node.props.dyn.motion, enter: "pop" };
  const original = JSON.stringify(node);
  const editor = openMotion(node);
  expect(JSON.stringify(node)).toBe(original);
  editor.enter.value = "pop";
  const scratch = structuredClone(node);
  editor.collect(scratch);
  expect(JSON.stringify(scratch.props.dyn.motion)).toBe(JSON.stringify(expected));
  expect(JSON.stringify(node)).toBe(original);
});

it("populates and collects untouched records byte-for-byte, including empty motion and explicit defaults", () => {
  const records: LeadgenComponentNode[] = [
    { type: "ContinueButton", question_id: "plain" },
    button({}),
    button({ turns: "glow", start: "show", enter: "theme" }),
    button({ delay_s: 0, turns: "none", start: "after_prev" }),
    button({ loop: "old-loop", enter: "old-enter", start: "old-start" }),
    button({ enter: ["pop"], start: ["show"] }),
  ];
  for (const node of records) {
    const original = JSON.stringify(node);
    // A replacement with identical JSON would also be a write.
    const dyn = node.props?.dyn as { motion: Motion } | undefined;
    Object.freeze(dyn?.motion);
    Object.freeze(dyn);
    Object.freeze(node.props);
    Object.freeze(node);
    const editor = openMotion(node);
    expect(JSON.stringify(node)).toBe(original);
    editor.collect();
    editor.collectStrip();
    expect(JSON.stringify(node)).toBe(original);
  }
});

it("preserves the button's other settings when the binder copies the whole motion group", () => {
  const widget = inspectorWidgets().find(def => def.id === "timeline");
  expect(widget).toMatchObject({ lane: "4", owns: ["props.dyn.motion"], source: { kind: "script" } });
  const node = button({ enter: "theme", turns: "glow", start: "show" });
  const original = JSON.stringify(node);
  const state = load(node, { live: true });
  const editor = openMotion(node);
  const bindings = std("part-button");
  const save = () => collect(state, bindings, () => undefined, (id, scratch) => {
    expect(id).toBe("timeline");
    editor.collect(scratch as LeadgenComponentNode);
  });
  expect(save()).toEqual({ record: node, changed: false, paths: [] });
  editor.enter.value = "pop";
  touch(state, "part-button/animation/how-it-appears");
  const result = save();
  expect(result.paths).toEqual(["props.dyn.motion"]);
  expect(JSON.stringify(result.record)).toBe(JSON.stringify(button({ enter: "pop", turns: "glow", start: "show" })));
  expect(JSON.stringify(node)).toBe(original);
});

it("changes one loop while keeping explicit defaults, nested siblings and their insertion order", () => {
  const saved = Object.freeze({ turns: "glow", delay_s: 0, enter: "theme", extra: { sequence: [3, 1] }, start: "delay" });
  const node = button(saved);
  const editor = openMotion(node);
  for (const loop of editor.loops) loop.checked = loop.value === "pulse";
  editor.collect();
  expect(JSON.stringify(node.props.dyn.motion)).toBe(JSON.stringify({ ...saved, loop: "pulse" }));
  expect(node.props.dyn.motion.extra).not.toBe(saved.extra);
  for (const loop of editor.loops) loop.checked = loop.value === "none";
  editor.collect();
  expect(JSON.stringify(node.props.dyn.motion)).toBe(JSON.stringify(saved));
});

it.each(["delay", "after_prev", "scroll"])("round-trips Extra wait in seconds with start %s", start => {
  expect(animation.find(c => c.label === "Extra wait before it starts")).toMatchObject({ t: "num", unit: "s" });
  const node = button({ turns: "glow", start });
  const editor = openMotion(node);
  for (const seconds of [0.25, 30, 0]) {
    editor.delay.value = String(seconds);
    editor.collect();
    expect(node.props.dyn.motion).toEqual({ turns: "glow", start, ...(seconds > 0 && { delay_s: seconds }) });
    expect(motionOptionGroup.validate(node.props.dyn.motion, node)).toEqual([]);
  }
});

it("clears a dependent delay on screen show and removes motion only after its last setting is cleared", () => {
  const node = button({ start: "delay", delay_s: 3, enter: "pop" });
  const editor = openMotion(node);
  editor.start.value = "show";
  editor.collect();
  expect(node.props.dyn.motion).toEqual({ enter: "pop" });
  editor.enter.value = "theme";
  editor.collect();
  expect(node.props.dyn).toEqual({});
});
