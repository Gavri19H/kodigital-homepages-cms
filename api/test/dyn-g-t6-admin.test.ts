// T6 walk-fit round: the Studio controls for G13, G14 and G15. Every new setting is
// picked (a tick box, a choice or the answer list) and saved only when it is set.
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { defaultVisualProps, validateVisualProps, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Node = { type: string; props: Record<string, unknown> & { dyn?: Record<string, unknown> }; choices?: unknown[]; internal_field?: string };
type Group = { populate(node: Node, root: MiniNode): void; collect(node: Node, root: MiniNode): void };

ensureDynamicRegistered();

// The Studio inspector with every dynamic block, running one group's real script.
function studio(key: string) {
  const registered = dynInspectorGroups().find(group => group.key === key)!;
  expect(registered.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`|[^\x00-\x7f]/);
  const document = miniDocument(`<body><main data-lg-quote-id="17"><div id="lg-studio-inspector">
    <div data-studio-panel="content">${studioDynInspectorPanels().content}</div></div></main></body>`);
  const root = document.querySelector(`[data-dyn-group="${key}"]`)!;
  const handlers = new Map<string, Group>();
  const fetch = vi.fn(async () => Response.json({ groups: [] }));
  runInNewContext(registered.script, {
    document, window: { __LG_STUDIO_DYN__: { group: (name: string, impl: Group) => handlers.set(name, impl) } },
    Event, fetch, URLSearchParams,
  });
  const group = handlers.get(key)!;
  return { root, group, document };
}

function check(root: MiniNode, selector: string, on: boolean) {
  const box = root.querySelector(selector)!;
  box.checked = on;
  box.fire("change");
}

describe("G13 / G14 Visual controls", () => {
  it("saves Pause while a pop-up is open and the Weeks axis only when picked", () => {
    const { root, group } = studio("l6_visual");
    const pause = root.querySelector("#lg-l6-pause-popup")!;
    expect(pause.closest("label")!.textContent.trim()).toBe("Pause while a pop-up is open");
    const axis = root.querySelector("#lg-l6-axis-kind")!;
    expect(axis.querySelectorAll("option").map(option => [option.value, option.textContent]))
      .toEqual([["dates", "Months between the dates"], ["weeks", "Weeks (Week 1 to N, one per point)"]]);
    const node: Node = { type: "Visual", props: structuredClone(defaultVisualProps("line")) as Node["props"] };
    group.populate(node, root);
    group.collect(node, root);
    expect(node.props).toEqual(defaultVisualProps("line"));
    pause.checked = true;
    axis.value = "weeks";
    group.collect(node, root);
    expect(node.props.fill).toEqual({ ...defaultVisualProps("line").fill, pause_for_popup: true });
    expect(node.props.axis_ticks).toEqual({ weeks: true });
    expect(validateVisualProps(node.props)).toEqual([]);
    group.populate({ type: "Visual", props: structuredClone(defaultVisualProps("line")) as Node["props"] }, root);
    expect([pause.checked, axis.value]).toEqual([false, "dates"]);
    group.populate(node, root);
    expect([pause.checked, axis.value]).toEqual([true, "weeks"]);
    pause.checked = false;
    axis.value = "dates";
    group.collect(node, root);
    expect(node.props.fill).not.toHaveProperty("pause_for_popup");
    expect(node.props).not.toHaveProperty("axis_ticks");
  });

  it("offers Words at start and end with two words, and Tick when full on bars", () => {
    const { root, group } = studio("l6_visual_kind");
    const line = root.querySelector('[data-l6-details="line"]')!;
    expect(line.querySelectorAll('[name="lg-l6-detail-labels"]').map(radio => radio.value)).toEqual(["ends", "every", "none", "words"]);
    expect(line.querySelector('label[for="lg-l6-detail-labels-words"]')!.textContent).toBe("Words at start and end");
    const words = line.querySelector("[data-l6-words]")!;
    const node: Node = { type: "Visual", props: structuredClone(defaultVisualProps("line")) as Node["props"] };
    group.populate(node, root);
    expect(words.hidden).toBe(true);
    for (const radio of line.querySelectorAll('[name="lg-l6-detail-labels"]')) radio.checked = radio.value === "words";
    root.querySelector("#lg-l6-detail-start-word")!.value = "Now";
    root.querySelector("#lg-l6-detail-end-word")!.value = "After 4 weeks";
    group.collect(node, root);
    expect(words.hidden).toBe(false);
    expect(node.props.line).toMatchObject({ labels: "words", start_word: "Now", end_word: "After 4 weeks" });
    expect(validateVisualProps(node.props)).toEqual([]);
    for (const radio of line.querySelectorAll('[name="lg-l6-detail-labels"]')) radio.checked = radio.value === "ends";
    group.collect(node, root);
    expect(node.props.line).not.toHaveProperty("start_word");
    expect(words.hidden).toBe(true);

    const bars: Node = { type: "Visual", props: structuredClone(defaultVisualProps("bars")) as Node["props"] };
    group.populate(bars, root);
    const tick = root.querySelector("#lg-l6-detail-tick")!;
    expect(tick.closest("label")!.textContent.trim()).toBe("Tick when full");
    expect(tick.checked).toBe(false);
    group.collect(bars, root);
    expect(bars.props.bars).toEqual(defaultVisualProps("bars").bars);
    tick.checked = true;
    group.collect(bars, root);
    expect((bars.props.bars as VisualProps["bars"])!.tick).toBe(true);
    group.populate(bars, root);
    expect(tick.checked).toBe(true);
  });
});

describe("G15 Units on choice questions", () => {
  const question = (): Node => ({
    type: "ButtonAnswerGroup", internal_field: "weight_goal", props: { label: "What is your weight goal?" },
    choices: [{ value: "lose_1_10", label: "Lose 1-10 kg" }, { value: "lose_10_20", label: "Lose 10-20 kg" }, { value: "undecided", label: "I haven't decided yet" }],
  });

  it("is a Units block on choice questions with its own radio names and one second-unit label per answer", () => {
    const registered = dynInspectorGroups().find(group => group.key === "choice_units")!;
    expect(registered).toMatchObject({ lane: "l2", tab: "content", title: "Units",
      target: { kind: "component", forTypes: ["ButtonAnswerGroup", "IconCardAnswerGrid", "ImageCardAnswerGrid", "MultiChoiceCardGroup"] } });
    const { root, group, document } = studio("choice_units");
    const names = (block: MiniNode) => new Set(block.querySelectorAll('input[type="radio"]').map(radio => radio.getAttribute("name")));
    expect(names(root)).toEqual(new Set(["l2-cunits-pair", "l2-cunits-start"]));
    expect(names(document.querySelector('[data-dyn-group="units"]')!)).toEqual(new Set(["l2-units-pair", "l2-units-start"]));
    expect(root.querySelector('[data-l2="units-factor"]')).toBeNull();
    const node = question();
    group.populate(node, root);
    const rows = root.querySelectorAll('[data-l2="units-answer"]');
    expect(rows.map(input => [input.getAttribute("data-value"), input.closest("label")!.textContent.trim()]))
      .toEqual([["lose_1_10", "Lose 1-10 kg"], ["lose_10_20", "Lose 10-20 kg"], ["undecided", "I haven't decided yet"]]);
    group.collect(node, root);
    expect(node.props).not.toHaveProperty("dyn");
    for (const radio of root.querySelectorAll('[data-l2="units-pair"]')) radio.checked = radio.value === "kg_lbs";
    rows[0]!.value = "Lose 2-20 lbs";
    rows[1]!.value = "Lose 20-45 lbs";
    group.collect(node, root);
    expect(node.props.dyn).toEqual({ choice_units: { pair: "kg_lbs", start: "a", labels: { lose_1_10: "Lose 2-20 lbs", lose_10_20: "Lose 20-45 lbs" } } });
    expect(new Set(root.querySelectorAll('[data-unit-label="b"]').map(span => span.textContent))).toEqual(new Set(["lbs"]));
    group.populate(node, root);
    expect(root.querySelectorAll('[data-l2="units-answer"]').map(input => input.value)).toEqual(["Lose 2-20 lbs", "Lose 20-45 lbs", ""]);
    for (const radio of root.querySelectorAll('[data-l2="units-pair"]')) radio.checked = radio.value === "";
    group.collect(node, root);
    expect(node.props.dyn).toEqual({});
  });

  it("keeps a custom pair to its two names", () => {
    const { root, group } = studio("choice_units");
    const node = question();
    group.populate(node, root);
    for (const radio of root.querySelectorAll('[data-l2="units-pair"]')) radio.checked = radio.value === "custom";
    root.querySelector('[data-l2="units-a"]')!.value = "st";
    root.querySelector('[data-l2="units-b"]')!.value = "lb";
    group.collect(node, root);
    expect(node.props.dyn).toEqual({ choice_units: { pair: "custom", start: "a", custom: { a: "st", b: "lb" }, labels: {} } });
  });
});
