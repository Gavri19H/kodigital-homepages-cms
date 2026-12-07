import { Script, runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { planOnlyThisClicks } from "../src/public/leadgen/dynamic/l2/only-this";
import { L2_KEYS } from "../src/public/leadgen/dynamic/l2/shared/types";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

ensureDynamicRegistered();
const group = dynOptionGroups().find(def => def.key === L2_KEYS.onlyThis)!;
const inspector = dynInspectorGroups().find(def => def.key === L2_KEYS.onlyThis)!;
const question = {
  type: "MultiChoiceCardGroup", question_id: "q_topics", question_key: "topics", internal_field: "field_topics",
  answer_type: "array", props: { label: "Topics" },
  choices: [
    { value: 0, label: "Walking", analytics_id: "walk" },
    { value: "hike", label: "Hiking", analytics_id: "hike" },
    { value: false, label: "None of these", analytics_id: "none" },
    { value: "skip", label: "Prefer not to say", analytics_id: "skip" },
  ],
} satisfies LeadgenComponentNode;

describe("only-this validation and public config", () => {
  it("accepts multiple exclusive answers and projects just their saved values in order", () => {
    const values = ["skip", "false"];
    const saved = { values, extra: "private" };
    const node = { ...question, props: { ...question.props, dyn: { only_this: saved } } };
    expect(group).toMatchObject({ lane: "l2", forTypes: ["MultiChoiceCardGroup"], packs: ["l2"] });
    expect(group.validate(saved, question)).toEqual([]);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(group.project(saved, question)).toEqual({ values });
    expect(projectSectionComponents([node])[0]!.dyn).toEqual({ only_this: { values } });
    expect(projectSectionComponents([question])[0]).not.toHaveProperty("dyn");
  });

  it.each([
    ["an unknown answer", ["old"], "values[0]", "old"],
    ["a duplicate", ["0", "0"], "values[1]", "Walking"],
    ["every answer", ["0", "hike", "false", "skip"], "values", "Walking"],
    ["a non-string value", [false], "values[0]", "None of these"],
  ] as const)("rejects %s and identifies the answer", (_reason, values, path, label) => {
    expect(group.validate({ values }, question)).toMatchObject([{ path, message: expect.stringContaining(label) }]);
    expect(group.project({ values }, question)).toBeUndefined();
  });

  it("rejects empty and malformed lists and omits them from public config", () => {
    for (const raw of [null, {}, { values: [] }, { values: "skip" }]) {
      expect(group.validate(raw, question)).toMatchObject([{ path: "values" }]);
      expect(group.project(raw, question)).toBeUndefined();
    }
  });
});

describe("clicks before the engine handles the tap", () => {
  const only = ["none", "skip"];
  it.each([
    ["an exclusive answer after two normal answers", ["walk", "hike"], "none", ["walk", "hike"]],
    ["a normal answer after an exclusive answer", ["none"], "walk", ["none"]],
    ["a normal answer after another normal answer", ["walk"], "hike", []],
    ["a second exclusive answer", ["none"], "skip", ["none"]],
    ["the selected exclusive answer again", ["none"], "none", []],
    ["a normal answer after restoring two exclusive answers", ["none", "skip"], "walk", ["none", "skip"]],
  ] as const)("plans the preliminary clicks for %s", (_scenario, selected, tapped, expected) => {
    expect(planOnlyThisClicks([...selected], tapped, only)).toEqual(expected);
  });

  it("delivers preliminary clicks to the quote root before the original tap, once per selected value", () => {
    const node = { ...question, props: { ...question.props, dyn: { only_this: { values: ["false", "skip"] } } } };
    const document = miniDocument(renderComponent(node, getFunnelDesign("default")));
    const host = document.querySelector("[data-question-id]")!;
    Object.assign(host, { contains: (el: MiniNode) => host === el || host.all().includes(el) });
    const listen = vi.spyOn(host, "addEventListener");
    const received: string[] = [];
    document.root.addEventListener("click", ({ target }) => {
      const button = target.closest("[data-lg-choice]");
      if (button) received.push(button.getAttribute("data-lg-choice")!);
    });

    interface Pack {
      boot(api: { answers(): Record<string, unknown> }): void;
      decorateComponent(comp: PublicSectionComponent, el: MiniNode): void;
    }
    const register = vi.fn<(lane: string, hooks: Pack) => void>();
    runInNewContext(LG_DYN_PACKS.l2!.js, {
      window: { __LG_DYN__: { register } }, Element: MiniNode,
      document: { createElement: () => ({}), head: { append() {} } },
    });
    const pack = register.mock.calls[0]![1];
    let selected: (string | number | boolean)[] = [0, "hike"];
    const answers = vi.fn(() => ({ field_topics: selected }));
    pack.boot({ answers });
    pack.decorateComponent(projectSectionComponents([question])[0]!, host);
    expect(listen).not.toHaveBeenCalled();
    const comp = projectSectionComponents([node])[0]!;
    pack.decorateComponent(comp, host);
    pack.decorateComponent(comp, host);
    expect(listen.mock.calls).toEqual([["click", expect.any(Function), true]]);

    host.querySelector('[data-lg-choice="false"] .lg-card-title')!.click();
    expect(received.splice(0)).toEqual(["0", "hike", "false"]);
    expect(answers).toHaveBeenCalledTimes(1);
    selected = [false];
    host.querySelector('[data-lg-choice="0"]')!.click();
    expect(received).toEqual(["false", "0"]);
    expect(answers).toHaveBeenCalledTimes(2);
  });
});

interface Controls {
  populate(node: LeadgenComponentNode, root: MiniNode): void;
  collect(node: LeadgenComponentNode, root: MiniNode): void;
}

function openInspector() {
  const register = vi.fn<(key: string, controls: Controls) => void>();
  new Script(inspector.script).runInNewContext({ window: { __LG_STUDIO_DYN__: { group: register } } });
  expect(register.mock.calls.map(([key]) => key)).toEqual(["only_this"]);
  const root = miniDocument(inspector.html()).root;
  const boxes = () => root.querySelectorAll('input[type="checkbox"][data-l2="only-this"][data-value]');
  return { controls: register.mock.calls[0]![1], root, boxes };
}

describe("Only this answer inspector", () => {
  it("registers on the Content tab and labels a checkbox for each current answer", () => {
    expect(inspector).toMatchObject({
      title: "Only this answer", tab: "content", target: { kind: "component", forTypes: ["MultiChoiceCardGroup"] },
    });
    const { controls, root, boxes } = openInspector();
    const node = structuredClone(question);
    controls.populate(node, root);
    expect(boxes().map(box => [box.getAttribute("data-value"), box.parentNode!.textContent.trim(), box.checked]))
      .toEqual(node.choices.map(choice => [String(choice.value), `"${choice.label}" clears the others`, false]));
    controls.collect(node, root);
    expect(node).toEqual(question);
  });

  it("saves and reopens checked answers, rebuilds edited choices and removes the last check", () => {
    const { controls, root, boxes } = openInspector();
    const media = { place: "top", size: "s" };
    const node = { ...structuredClone(question), props: { dyn: { answer_media: media } } };
    controls.populate(node, root);
    boxes()[2]!.checked = true;
    boxes()[3]!.checked = true;
    controls.collect(node, root);
    expect(node.props.dyn).toEqual({ answer_media: media, only_this: { values: ["false", "skip"] } });
    controls.populate(node, root);
    expect(boxes().map(box => box.checked)).toEqual([false, false, true, true]);

    node.choices = [
      { ...node.choices[3]!, label: "<Skip>" },
      { value: 'new"value', label: "New answer", analytics_id: "new" },
    ];
    controls.collect(node, root);
    expect(node.props.dyn).toHaveProperty("only_this.values", ["skip"]);
    controls.populate(node, root);
    expect(boxes().map(box => [box.getAttribute("data-value"), box.parentNode!.textContent.trim(), box.checked]))
      .toEqual([["skip", '"<Skip>" clears the others', true], ['new"value', '"New answer" clears the others', false]]);
    boxes()[0]!.checked = false;
    controls.collect(node, root);
    expect(node.props.dyn).toEqual({ answer_media: media });
  });
});
