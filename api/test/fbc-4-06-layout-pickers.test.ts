import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { entryForNode, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { severalStatsInsertArgs } from "../src/admin/leadgen/inspector/spec/parts-content";
import { validateSectionContent, type DynamicComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { defaultVisualProps, validateVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const direction = "part-group/style/direction";
const doneSteps = "part-in-page-progress/style/done-steps";
const stack = {
  type: "Stack", question_id: "group", props: { gap: "l", align: "end" },
  children: [{ type: "TextBlock", question_id: "caption", props: { role: "body", text: "Your results" } }],
};
const progress = {
  type: "InPageProgress", question_id: "progress",
  props: { look: "down_page", step_texts: ["Answers", "Your plan"], current_step_motion: "still" },
};

function expectValid(node: DynamicComponentNode) {
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
}

function openStylePicker(id: string, node: DynamicComponentNode) {
  const entry = id.split("/")[0]!;
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: "layout" }, { entries: [entry] }));
  const inspector: {
    select(node: DynamicComponentNode): void;
    collect(node: DynamicComponentNode): { record: DynamicComponentNode; changed: boolean };
    changes(): { path: string }[];
  } = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: { addEventListener() {} } });
  const before = JSON.stringify(node);
  inspector.select(node);
  const panel = document.querySelector(`[data-insp-entry="${entry}"]`)!;
  expect(panel.hidden).toBe(false);
  panel.querySelector('[data-insp-tab-btn="Style"]')!.click();
  const untouched = inspector.collect(node);
  expect(JSON.stringify(node)).toBe(before);
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(before);
  expect(inspector.changes()).toEqual([]);

  const field = panel.querySelector(`[data-insp-tab="Style"] [data-insp-control="${id}"]`)!;
  const option = (label: string) => field.querySelectorAll("button[data-insp-option]")
    .find(button => button.getAttribute("data-insp-option") === label)!;
  return {
    field, option,
    selected: () => field.querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option"),
    pick(label: string, expected: DynamicComponentNode, path?: string) {
      const expectedJson = JSON.stringify(expected);
      option(label).click();
      expect(inspector.changes().map(change => change.path)).toEqual(path ? [path] : []);
      const saved = inspector.collect(node);
      expect(saved.changed).toBe(path !== undefined);
      expect(JSON.stringify(saved.record)).toBe(expectedJson);
      expectValid(saved.record);
      return saved.record;
    },
  };
}

it("picks each Group direction picture, changes only direction and renders the chosen layout", () => {
  expectValid(stack);
  const group = openStylePicker(direction, stack);
  expect(group.selected()).toBe("Top to bottom");
  expect(group.option("Top to bottom").querySelector("[data-insp-drawing] .m-col span")).not.toBeNull();
  expect(group.option("Side by side").querySelector("[data-insp-drawing] .m-row span")).not.toBeNull();
  const row = group.pick("Side by side", { ...stack, props: { ...stack.props, direction: "horizontal" } }, "props.direction");
  expect(renderComponent(row, getFunnelDesign())).toContain('data-direction="horizontal"');
  const reopened = openStylePicker(direction, row);
  expect(reopened.selected()).toBe("Side by side");
  const column = reopened.pick("Top to bottom", stack, "props.direction");
  expect(renderComponent(column, getFunnelDesign())).toContain('data-direction="vertical"');
});

it("round-trips all three Done steps chips and changes only the completed-step setting", () => {
  expectValid(progress);
  let node: DynamicComponentNode = progress;
  let picker = openStylePicker(doneSteps, node);
  expect(picker.selected()).toBe("Tick");
  for (const [label, stored] of [["Filled", "filled"], ["Number stays", "number"], ["Tick", undefined]] as const) {
    const expected = stored ? { ...progress, props: { ...progress.props, done_steps: stored } } : progress;
    node = picker.pick(label, expected, "props.done_steps");
    picker = openStylePicker(doneSteps, node);
    expect(picker.selected()).toBe(label);
  }
});

const defaults = [
  { id: direction, node: stack, prop: "direction", stored: "vertical", label: "Top to bottom" },
  { id: doneSteps, node: progress, prop: "done_steps", stored: "tick", label: "Tick" },
] as const;

it.each(defaults)("shows $label for explicit and absent $prop and leaves both records intact", ({ id, node, prop, stored, label }) => {
  const bare = { type: node.type, question_id: node.question_id };
  expectValid(bare);
  const picker = openStylePicker(id, bare);
  expect(picker.selected()).toBe(label);
  picker.pick(label, bare);
  const explicit = { ...node, props: { ...node.props, [prop]: stored } };
  expectValid(explicit);
  expect(openStylePicker(id, explicit).selected()).toBe(label);
});

it.each(defaults)("keeps an unknown $prop until the operator picks a replacement", ({ id, node, prop, label }) => {
  const picker = openStylePicker(id, { ...node, props: { ...node.props, [prop]: "legacy" } });
  const custom = picker.field.querySelector('[data-insp-custom-kept][aria-pressed="true"]')!;
  expect(custom.textContent).toBe("Custom (kept)");
  expect(custom.disabled).toBe(true);
  picker.pick(label, node, "props." + prop);
});

it("opens valid line Visuals with and without line settings and checks the shape-only write", () => {
  const complete = defaultVisualProps("line");
  const withoutLine = { kind: "line", fill: complete.fill };
  for (const props of [withoutLine, complete]) {
    const node = { type: "Visual", question_id: "forecast", props };
    expect(validateVisualProps(props)).toEqual([]);
    expectValid(node);
    expect(entryForNode(node)).toBe("part-line-chart");
    openStylePicker("part-line-chart/style/line-shape", node);
  }
  const issues = validateVisualProps({ ...withoutLine, line: { shape: "straight" } });
  expect(issues.map(issue => issue.path).sort()).toEqual(["props.line.area", "props.line.gradient", "props.line.labels", "props.line.points"]);
});

it.each([
  { label: "One", children: [] },
  { label: "Two side by side", children: ["BigNumber", "BigNumber"] },
  { label: "Three side by side", children: ["BigNumber", "BigNumber", "BigNumber"] },
])("prepares the Studio insert for '$label' without changing the selected Highlight", ({ label, children }) => {
  const stat = { type: "BigNumber", question_id: "goal", props: { number: { num: 82 }, label: "Goal" } };
  expectValid(stat);
  const original = JSON.stringify(stat);
  const studio = { selected: () => stat, insert: vi.fn() };
  const args = severalStatsInsertArgs(studio.selected(), label);
  if (args) studio.insert(...args);
  expect(studio.insert.mock.calls).toEqual(children.length ? [
    ["Stack", { where: "after", ref: "goal" }, children, { direction: "horizontal" }],
  ] : []);
  expect(JSON.stringify(stat)).toBe(original);
});
