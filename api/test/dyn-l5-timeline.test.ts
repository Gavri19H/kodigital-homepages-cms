import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { timelineInspectorGroup } from "../src/admin/leadgen/dynamic/l5/timeline";
import { studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { SECTION_STUDIO_SCRIPT, studioTypeMeta } from "../src/admin/leadgen/ui-section-studio";
import { register } from "../src/public/leadgen/dynamic/l5";
import { scheduleParts, type SchedulePart } from "../src/public/leadgen/dynamic/l5/client/schedule";
import { MOTION_ENTERS, MOTION_STARTS } from "../src/public/leadgen/dynamic/l5/motion-option";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

beforeEach(__resetDynamicRegistryForTests);
afterEach(__resetDynamicRegistryForTests);

function islandFunction(script: string, name: string): string {
  const declaration = new RegExp(`^  function ${name}\\([^\\n]*\\) \\{(?:[^\\n]*\\}$|[\\s\\S]*?^  \\})`, "m");
  const match = script.match(declaration);
  if (!match) throw new Error(`Missing Studio function ${name}`);
  return match[0];
}

it("starts the first after-prev part at its delay and chains on the longest effect", () => {
  const parts: SchedulePart[] = [
    { id: "first", enter: "theme", start: "after_prev", delay: 0.13 },
    { id: "count", enter: "fade", start: "after_prev", delay: 0.17, countUp: 1.5, reveal: 0.8 },
    { id: "reveal", enter: "slide", start: "after_prev", delay: 0, countUp: 0.5, reveal: 1.35 },
    { id: "plain", enter: "none", start: "show", delay: 0 },
    { id: "zero", enter: "none", start: "delay", delay: 0, countUp: 0, reveal: 0 },
    { id: "rounded", enter: "pop", start: "show", delay: 0.123 },
  ];
  expect(scheduleParts(parts, 400)).toStrictEqual([
    { id: "first", start: 0.13, end: 0.53 },
    { id: "count", start: 0.7, end: 2.2 },
    { id: "reveal", start: 2.2, end: 3.55 },
    { id: "plain", start: 0, end: 0 },
    { id: "zero", start: 0, end: 0 },
    { id: "rounded", start: 0.12, end: 0.52 },
  ]);
  expect(scheduleParts([], 400)).toStrictEqual([]);
});

it("links successive scroll-dependent parts to their immediate predecessors and resets on a timed start", () => {
  const parts: SchedulePart[] = [
    { id: "scroll", enter: "fade", start: "scroll", delay: 0.5 },
    { id: "next", enter: "none", start: "after_prev", delay: 0.2, countUp: 2 },
    { id: "third", enter: "pop", start: "after_prev", delay: 0 },
    { id: "reset", enter: "none", start: "delay", delay: 0.3 },
    { id: "timed", enter: "slide", start: "after_prev", delay: 0 },
    { id: "another-scroll", enter: "theme", start: "scroll", delay: 0 },
  ];
  expect(scheduleParts(parts, 600)).toStrictEqual([
    { id: "scroll", start: null, end: null },
    { id: "next", start: null, end: null, after: "scroll" },
    { id: "third", start: null, end: null, after: "next" },
    { id: "reset", start: 0.3, end: 0.3 },
    { id: "timed", start: 0.3, end: 0.9 },
    { id: "another-scroll", start: null, end: null },
  ]);
});

it("carries the full end time across fractional after-prev delays and rounds only the returned rows", () => {
  const parts: SchedulePart[] = ["first", "second", "third", "fourth"].map(id => ({
    id, enter: "none", start: "after_prev", delay: 0.004, countUp: 0.004,
  }));
  expect(scheduleParts(parts, 400)).toStrictEqual([
    { id: "first", start: 0, end: 0.01 },
    { id: "second", start: 0.01, end: 0.02 },
    { id: "third", start: 0.02, end: 0.02 },
    { id: "fourth", start: 0.03, end: 0.03 },
  ]);
});

function seededParts(seed: number): SchedulePart[] {
  let state = seed;
  function pick<T>(choices: readonly T[]): T {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return choices[(state >>> 0) % choices.length]!;
  }
  const durations = [undefined, 0, 0.08, 0.25, 0.333, 0.4, 1.5, 2.34];
  return Array.from({ length: 18 }, (_, index) => ({
    id: `part-${index}`,
    enter: pick(MOTION_ENTERS),
    start: pick(MOTION_STARTS),
    delay: pick([0, 0.01, 0.29, 1.2, 3.02, 30]),
    countUp: pick(durations),
    reveal: pick(durations),
  }));
}

it("keeps the Studio script in ES5 and matches every runtime row across 50 seeded mixes", () => {
  const script = timelineInspectorGroup.script;
  expect(script).not.toMatch(/=>|`|\b(?:const|let|async|await)\b/);
  const studioSchedule = runInNewContext(`${islandFunction(script, "scheduleParts")}\nscheduleParts`) as typeof scheduleParts;
  for (let seed = 1; seed <= 50; seed++) {
    const parts = seededParts(seed);
    const enterMs = [250, 400, 600][seed % 3]!;
    const rows = scheduleParts(parts, enterMs);
    // Copy the VM output into this realm before comparing exact values and keys.
    expect(Array.from(studioSchedule(parts, enterMs), row => ({ ...row })), `seed ${seed}`).toStrictEqual(rows);
    expect(rows.map(row => row.id), `seed ${seed}`).toEqual(parts.map(part => part.id));
    rows.forEach((row, index) => {
      const part = parts[index]!;
      const previous = rows[index - 1];
      const context = `seed ${seed}, ${part.id}`;
      if (part.start === "scroll") {
        expect(row, context).toStrictEqual({ id: part.id, start: null, end: null });
      } else if (part.start === "after_prev" && previous?.end === null) {
        expect(row, context).toStrictEqual({ id: part.id, start: null, end: null, after: previous.id });
      } else {
        expect(row.start, context).toEqual(expect.any(Number));
        expect(row.end, context).toEqual(expect.any(Number));
        expect(row, context).not.toHaveProperty("after");
        expect(row.end!, context).toBeGreaterThanOrEqual(row.start!);
        if (part.start === "after_prev" && previous) {
          expect(row.start!, context).toBeGreaterThanOrEqual(previous.end!);
        } else {
          expect(row.start, context).toBe(part.delay);
        }
      }
    });
  }
});

function openTimeline(components: object[], questionId: string, settingsHtml = "", fetchTheme?: (url: string) => Promise<Response>) {
  registerDynamicLanes([{ register }]);
  const panels = studioDynInspectorPanels();
  const document = miniDocument(`${settingsHtml}<aside id="lg-studio-inspector">${panels.motion}</aside>`);
  const helpers = [
    "cloneJson", "cleanupEmpty", "typeMeta", "isContainerType", "isQuestionGroupType", "typeLabel", "walkTree",
    "findRefIn", "findRef", "selectedNode", "trimStr", "clearChildren", "stripInputFor",
  ].map(name => islandFunction(SECTION_STUDIO_SCRIPT, name)).join("\n");
  const timers: (() => void)[] = [];
  const error = vi.fn();
  const afterModelChange = vi.fn();
  const select = runInNewContext(`
    ${helpers}
    ${studioDynClient()!.script}
    (function (qid) { selectedQuestionId = qid; populateDynGroups(selectedNode(), 'motion'); });
  `, {
    window: {}, document, fetch: fetchTheme, state: { content: { components } }, studioMeta: { types: studioTypeMeta() },
    selectedQuestionId: null, currentInspectorTab: "motion", afterModelChange, console: { error },
    setTimeout(callback: () => void, delay: number) {
      expect(delay).toBe(0);
      timers.push(callback);
    },
  }) as (qid: string) => void;
  select(questionId);
  const group = document.querySelector('[data-dyn-group="motion_timeline"]')!;
  const timeline = group.querySelector("[data-l5-timeline]")!;
  return {
    document, group, timeline, select, timers, error, afterModelChange,
    rows: () => timeline.querySelectorAll("[data-l5-timeline-row]"),
    flush: () => { for (const redraw of timers.splice(0)) redraw(); },
  };
}

function rowTiming(row: MiniNode) {
  const timed = row.querySelector("[data-start-s]") ?? row;
  const start = timed.getAttribute("data-start-s");
  const end = timed.getAttribute("data-end-s");
  return [start === "scroll" ? null : start === null ? undefined : Number(start), end === null ? null : Number(end)];
}

function percent(bar: MiniNode, property: "left" | "width"): number {
  const inlineStyle = bar.getAttribute("style") ?? "";
  const value = bar.style[property] ?? inlineStyle.match(new RegExp(`(?:^|;)\\s*${property}:\\s*([^;]+)`))?.[1]?.trim();
  expect(value).toMatch(/^[\d.]+%$/);
  return Number.parseFloat(value!);
}

it("uses the selected preview theme for Follow theme and chained entry times", async () => {
  const pickerHtml = '<select id="lg-preview-theme"><option value="">Navy</option><option value="walk">Walk</option><option value="run">Run</option></select>';
  const fetchTheme = vi.fn<(url: string) => Promise<Response>>();
  const nodes = ["first", "second"].map(question_id => ({
    type: "TextBlock", question_id, props: { dyn: { motion: { start: "after_prev" } } },
  }));
  const ui = openTimeline(nodes, "first", pickerHtml, fetchTheme);
  const picker = ui.document.getElementById("lg-preview-theme")!;
  const follow = ui.document.querySelector('#lg-l5-motion-enter option[value="theme"]')!;
  const note = ui.group.querySelector("[data-l5-timeline-speed]")!;
  for (const [id, speed, enter, seconds] of [["walk", "Calm", "pop", 0.6], ["run", "Quick", "slide", 0.25]] as const) {
    fetchTheme.mockResolvedValueOnce(Response.json({ item: { dyn: { motion: { speed: speed.toLowerCase(), enter } } } }));
    picker.value = id;
    picker.fire("change");
    await vi.waitFor(() => expect(follow.textContent).toBe(`Follow theme (${enter})`));
    ui.flush();
    expect(fetchTheme).toHaveBeenLastCalledWith("/api/admin/leadgen/themes/" + id, expect.objectContaining({ credentials: "same-origin" }));
    expect(note.textContent).toBe(`Times at ${speed} speed.`);
    expect(ui.rows().map(rowTiming)).toEqual([[0, seconds], [seconds, 2 * seconds]]);
  }
  picker.value = "";
  picker.fire("change");
  ui.flush();
  expect([follow.textContent, note.textContent]).toEqual(["Follow theme (fade up)", "Times at Normal speed."]);
  expect(ui.rows().map(rowTiming)).toEqual([[0, 0.4], [0.4, 0.8]]);
  expect(fetchTheme).toHaveBeenCalledTimes(2);
  expect(ui.afterModelChange).not.toHaveBeenCalled();
});

it("labels the fallback timing on a failed theme read and ignores a superseded response", async () => {
  const pickerHtml = '<select id="lg-preview-theme"><option value="">Navy</option><option value="old">Old</option><option value="new">New</option></select>';
  let reply!: (response: Response) => void;
  const fetchTheme = vi.fn()
    .mockReturnValueOnce(new Promise<Response>(resolve => { reply = resolve; }))
    .mockResolvedValueOnce(new Response("", { status: 404 }));
  const ui = openTimeline([{ type: "TextBlock", question_id: "a" }], "a", pickerHtml, fetchTheme);
  const picker = ui.document.getElementById("lg-preview-theme")!;
  for (const id of ["old", "new"]) {
    picker.value = id;
    picker.fire("change");
  }
  const note = ui.group.querySelector("[data-l5-timeline-speed]")!;
  await vi.waitFor(() => expect(note.textContent).toBe("Preview theme unavailable. Times at Normal speed."));
  reply(Response.json({ item: { dyn: { motion: { speed: "quick", enter: "pop" } } } }));
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(note.textContent).toBe("Preview theme unavailable. Times at Normal speed.");
  expect(ui.document.querySelector('#lg-l5-motion-enter option[value="theme"]')?.textContent).toBe("Follow theme");
});

it("populates the registered strip in reading order with clipped labels, scroll markers, and the Normal axis", () => {
  const title = { type: "TextBlock", question_id: "title", props: { text: "Early <marked> intro on the screen" } };
  const count = {
    type: "TextBlock", id: "count-mount", question_id: "count", props: { text: "Running count", dyn: {
      count_up: { from: 0 }, motion: { enter: "none", start: "after_prev", delay_s: 0.25 },
    } },
  };
  const scroll = { type: "ImageBlock", question_id: "photo", props: { dyn: { motion: { enter: "fade", start: "scroll" } } } };
  const chained = { type: "TextBlock", question_id: "chained", props: { text: "Image caption", dyn: { motion: { start: "after_prev" } } } };
  const next = { type: "ContinueButton", question_id: "next" };
  const card = {
    type: "CardPanel", question_id: "card", props: { dyn: {
      limit: { max: 2, reveal: "one_by_one" }, motion: { enter: "slide", start: "delay", delay_s: 0.5 },
    } },
    children: [count, { type: "Stack", question_id: "photo-stack", children: [scroll, chained] }, next],
  };
  const grid = {
    type: "GridContainer", question_id: "grid", props: { dyn: { limit: { reveal: "one_by_one", gap_s: 0 }, motion: { enter: "pop" } } },
    children: [
      { type: "TextBlock", question_id: "zero", props: { text: "Zero count", dyn: { count_up: { from: 0, seconds: 0 } } } },
      { type: "Spacer", question_id: "spacer", props: { dyn: { motion: { enter: "none", start: "after_prev" } } } },
    ],
  };
  const ui = openTimeline([{ type: "Stack", question_id: "shell", children: [title, card, grid] }], count.question_id);
  expect(ui.document.querySelectorAll('[data-studio-panel="motion"] [data-dyn-group]').map(group => group.getAttribute("data-dyn-group")))
    .toEqual(["motion", "motion_timeline"]);
  expect(ui.group.hidden).toBe(false);
  expect(ui.group.textContent).toContain("Screen timeline");
  expect(ui.group.textContent).toContain("Times at Normal speed.");
  const rows = ui.rows();
  expect(rows).toHaveLength(9);
  const labels = ["Text", "Question card", "Text", "Image / Logo", "Text", "Continue button", "Answer grid", "Text", "Spacer"];
  rows.forEach((row, index) => expect(row.textContent.trim().startsWith(labels[index]!)).toBe(true));
  expect(rows[0]!.textContent).toContain(title.props.text.slice(0, 24));
  expect(rows[0]!.textContent).not.toContain(title.props.text.slice(0, 25));
  expect(rows[2]!.textContent).toContain(count.props.text);
  expect(rows[4]!.textContent).toContain(chained.props.text);
  expect(rows.filter(row => row.getAttribute("aria-current") === "true")).toEqual([rows[2]]);

  const schedules = scheduleParts([
    { id: "title", enter: "none", start: "show", delay: 0 },
    { id: "card", enter: "slide", start: "delay", delay: 0.5, reveal: 0.8 },
    { id: "count", enter: "none", start: "after_prev", delay: 0.25, countUp: 1.5 },
    { id: "photo", enter: "fade", start: "scroll", delay: 0 },
    { id: "chained", enter: "theme", start: "after_prev", delay: 0 },
    { id: "next", enter: "none", start: "show", delay: 0 },
    { id: "grid", enter: "pop", start: "show", delay: 0, reveal: 0.4 },
    { id: "zero", enter: "none", start: "show", delay: 0, countUp: 0 },
    { id: "spacer", enter: "none", start: "after_prev", delay: 0 },
  ], 400);
  expect(rows.map(rowTiming)).toEqual(schedules.map(({ start, end }) => [start, end]));
  for (const row of [rows[3]!, rows[4]!]) {
    expect(row.querySelector("[data-l5-timeline-bar]")).toBeNull();
    expect(row.textContent).toContain("on scroll");
  }
  for (const [index, row] of rows.entries()) {
    const expected = schedules[index]!;
    if (expected.start === null || expected.end === null) continue;
    const bar = row.querySelector("[data-l5-timeline-bar]")!;
    expect(bar).not.toBeNull();
    expect(rowTiming(bar)).toEqual([expected.start, expected.end]);
    expect(percent(bar, "left")).toBeCloseTo(expected.start / 4 * 100);
    expect(percent(bar, "width")).toBeCloseTo((expected.end - expected.start) / 4 * 100);
  }
  const ticks = ui.timeline.all().filter(el => el.children.length === 0).map(el => el.textContent.trim());
  expect(ticks.filter(label => /^\d+ s$/.test(label))).toEqual(["0 s", "1 s", "2 s", "3 s", "4 s"]);
  ui.select(chained.question_id);
  expect(ui.rows().filter(row => row.getAttribute("aria-current") === "true")).toEqual([ui.rows()[4]]);
  expect(ui.error).not.toHaveBeenCalled();
});

it("uses the authored text for different part types and keeps the twenty-fourth character whole", () => {
  const emojiPrefix = "12345678901234567890123🧭";
  const components = [
    { type: "SuccessState", question_id: "success", props: { message: "Request received" } },
    { type: "FreeTextQuestion", question_id: "placeholder", props: { placeholder: "Enter your name" } },
    { type: "EmailInputQuestion", question_id: "helper", props: { helper: "Use your work address" } },
    { type: "LegalNote", question_id: "legal", props: { html: "<strong>Privacy</strong> &amp; terms" } },
    { type: "QuestionHeadline", question_id: "headline", bind: "section_headline" },
    { type: "TextBlock", question_id: "emoji", props: { text: `${emojiPrefix}Z rest` } },
  ];
  const ui = openTimeline(components, "headline", '<input id="lg-section-headline" name="headline_text" value="Your next step">');
  const labels = ui.rows().map(row => row.textContent.trim());
  const expected = [
    ["Success state", "Request received"], ["Text", "Enter your name"], ["Email", "Use your work address"],
    ["Legal note", "<strong>Privacy</strong>"], ["Question headline", "Your next step"], ["Text", emojiPrefix],
  ] as const;
  expect(labels).toHaveLength(expected.length);
  expected.forEach(([type, snippet], index) => {
    expect(labels[index]!.startsWith(type), type).toBe(true);
    expect(labels[index]!.endsWith(snippet), type).toBe(true);
  });
  expect(ui.rows()[3]!.querySelector("strong")).toBeNull();
  expect(ui.error).not.toHaveBeenCalled();
});

it("times reveals by direct children and respects the stored cap, gap, and count-up endpoints", () => {
  const space = (id: string) => ({ type: "Spacer", question_id: id });
  const direct = {
    type: "CardPanel", question_id: "direct", props: { dyn: { limit: { max: 50, reveal: "one_by_one", gap_s: 0.1 } } },
    children: [
      { type: "Stack", question_id: "nested", children: [space("inside-1"), space("inside-2"), space("inside-3")] },
      space("direct-1"), space("direct-2"),
    ],
  };
  const capped = {
    type: "GridContainer", question_id: "capped", props: { dyn: {
      limit: { max: 2, reveal: "one_by_one", gap_s: 5 }, motion: { enter: "slide" },
    } },
    children: [space("capped-1"), space("capped-2"), space("capped-3")],
  };
  const single = {
    type: "Columns", question_id: "single", props: { dyn: {
      limit: { max: 1, reveal: "one_by_one", gap_s: 5 }, motion: { enter: "pop" },
    } },
    children: [space("single-1"), space("single-2")],
  };
  const countUp = (id: string, seconds: number) => ({
    type: "TextBlock", question_id: id, props: { text: "100", dyn: { count_up: { from: 0, seconds } } },
  });
  const ui = openTimeline([direct, capped, single, countUp("short", 0.3), countUp("long", 10)], direct.question_id);
  const rows = ui.rows().filter(row => row.textContent.trim() !== "Spacer");
  expect(rows.map(rowTiming)).toEqual([[0, 0.2], [0, 5.4], [0, 0.4], [0, 0.3], [0, 10]]);
  expect(ui.error).not.toHaveBeenCalled();
});

it("redraws after input and change have collected unsaved motion edits", () => {
  const node = {
    type: "TextBlock", question_id: "edited", props: { dyn: { motion: { enter: "fade", start: "delay", delay_s: 0.2 } } },
  };
  const ui = openTimeline([node], node.question_id);
  const delay = ui.document.getElementById("lg-l5-motion-delay")!;
  const starts = ui.document.getElementById("lg-l5-motion-start")!;
  const timing = () => rowTiming(ui.rows()[0]!);
  expect(timing()).toEqual([0.2, 0.6]);
  expect(ui.timeline.textContent).toMatch(/0 s.*1 s/);

  delay.value = "1.2";
  delay.fire("input");
  expect(node.props.dyn.motion).toEqual({ enter: "fade", start: "delay", delay_s: 1.2 });
  expect(timing()).toEqual([0.2, 0.6]);
  expect(ui.timers).toHaveLength(1);
  ui.flush();
  expect(timing()).toEqual([1.2, 1.6]);

  starts.value = "scroll";
  starts.fire("change");
  expect(node.props.dyn.motion).toEqual({ enter: "fade", start: "scroll", delay_s: 1.2 });
  expect(timing()).toEqual([1.2, 1.6]);
  expect(ui.timers).toHaveLength(1);
  ui.flush();
  expect(timing()).toEqual([null, null]);
  expect(ui.rows()[0]!.textContent).toContain("on scroll");
  expect(ui.afterModelChange).toHaveBeenCalledTimes(2);
  expect(ui.error).not.toHaveBeenCalled();
});

it("draws the builder timeline with the current part, zero duration, delayed bars and scroll triggers", () => {
  const document = miniDocument('<details data-screen-timeline><span data-timing-speed></span><div data-timing-rows></div></details>');
  const parts = [
    { type: "TextBlock", props: { text: "Zero" } },
    { type: "TextBlock", props: { text: "Delayed", dyn: { motion: { enter: "none", delay_s: 2 }, count_up: { seconds: 2 } } } },
    { type: "TextBlock", props: { text: "Scroll", dyn: { motion: { start: "scroll" } } } },
  ];
  const root = document.querySelector("[data-screen-timeline]")!;
  const group = vi.fn(), openSection = vi.fn();
  runInNewContext(timelineInspectorGroup.v2Script!, {
    document, window: { __studio: { openSection }, __LG_STUDIO_DYN__: { group } }, state: { content: { components: parts } },
    typeLabel: () => "Text", isContainerType: () => false, isQuestionGroupType: () => false,
    walkTree: (nodes: object[], _: number, visit: (node: object) => void) => nodes.forEach(visit),
  });
  const timing = group.mock.calls[0]![1];
  timing.populate(parts[1], root);
  expect(root.textContent).toContain("0 s to 0 s");
  expect(root.textContent).toContain("On scroll");
  const current = root.querySelector('[aria-current="true"]')!;
  expect(current.textContent).toContain("2 s to 4 s");
  // Switching back to the refused Desktop wait has already detached the old switch.
  const editor = document.createElement("div"), toggle = document.createElement("button");
  editor.setAttribute("data-part-start", "title");
  const click = current.listeners.get("click")![0]!;
  click.call(current, { target: toggle, composedPath: () => [toggle, editor, current] } as any);
  expect(openSection).not.toHaveBeenCalled();
  expect(current.querySelector("[data-timing-track] i")?.style.width).toBe("50%");
  timing.populate(parts[0], root);
  expect(root.querySelector('[aria-current="true"]')!.textContent).toContain("Zero");
});
