import { Script } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { WidgetBinding } from "../src/admin/leadgen/inspector/types";
import type { ListConfig } from "../src/admin/leadgen/inspector/widgets/list";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import type { DynIssue } from "../src/public/leadgen/dynamic/registry";
import { readTableProps } from "../src/public/leadgen/dynamic/table/model";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const entry = "part-bars-chart";
const control = entry + "/content/bars-1-to-8";
const path = "props.bars.items";
const config = {
  mode: "values", path, max: 8,
  row: { fields: [
    { key: "label", label: "Label", kind: "text" },
    { key: "value", label: "Value", kind: "value-ref" },
  ] },
} as const satisfies ListConfig;

function barsPart() {
  const props = defaultVisualProps("bars");
  const items = [
    { label: "Start", value: { num: 0 } },
    { label: "Middle", value: { num: 35 } },
    { label: "Finish", value: { num: 80 }, conditional: { field: "plan", eq: "plus" } },
  ];
  return { type: "Visual", question_id: "bars", props: { ...props, bars: { ...props.bars!, items } } };
}

interface Inspector {
  populate(id: string, record: unknown, target?: { row: number }): void;
  collect<T>(record: T): { changed: boolean; record: T };
  changes(): { path: string }[];
}

function listPanel(id: string, settings: Extract<ListConfig, { mode: "values" }>, siblings: Record<string, WidgetBinding> = {},
  options: { quoteId?: number; fetch?: typeof fetch } = {}) {
  const entryId = id.split("/")[0]!;
  const binding: WidgetBinding = { kind: "widget", widget: "list", owns: [settings.path], covers: [id], config: settings };
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([
    { lane: "4", entries: [entryId], bindings: { [id]: binding, ...siblings }, pending: [] },
  ]);
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: options.quoteId ?? null, sectionPublicId: null }, { entries: [entryId] }));
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: Inspector };
  new Script(inspectorClientScript()).runInNewContext({ window, document, fetch: options.fetch });
  const api = window.__LG_INSPECTOR__;
  const slot = document.querySelector('[data-insp-widget-slot="list"]')!;
  return { api, slot, document };
}

function panel(siblings?: Record<string, WidgetBinding>) {
  const ui = listPanel(control, config, siblings);
  const part = barsPart();
  ui.api.populate(entry, part);
  return { ...ui, part };
}

function click(root: MiniNode, label: string) {
  const button = root.querySelectorAll("button").find(el => el.getAttribute("aria-label") === label || el.textContent === label);
  if (!button) throw new Error("Missing button " + label);
  button.click();
}

function edit(input: MiniNode, value: string) {
  input.value = value;
  input.fire("input");
}

afterEach(() => vi.restoreAllMocks());

describe("typed rows in the Bars list", () => {
  it("shows each label in a text field and each value as a summary with Edit", () => {
    const { part, slot } = panel();
    const rows = slot.querySelectorAll("li");
    expect(rows).toHaveLength(3);
    part.props.bars.items.forEach((bar, index) => {
      const row = rows[index]!;
      expect(row.textContent).toContain(String(bar.value.num));
      const label = row.querySelector('input[type="text"]');
      expect(label?.getAttribute("aria-label")).toContain("Label");
      expect(label?.value).toBe(bar.label);
      expect(row.querySelectorAll("input")).toHaveLength(1);
      expect(row.querySelectorAll("button").some(button => button.textContent === "Edit")).toBe(true);
    });
  });

  it("moves the third whole bar up, preserving all value objects and the undeclared conditional", () => {
    const { api, part, slot } = panel();
    const original = structuredClone(part);
    const [first, second, third] = original.props.bars.items;
    const move = slot.querySelectorAll("button").find(button => button.getAttribute("aria-label") === "Move item 3 up");
    expect(move).toBeDefined();
    move!.click();
    const result = api.collect(part);
    expect(result.changed).toBe(true);
    expect(JSON.stringify(result.record.props.bars.items)).toBe(JSON.stringify([first, third, second]));
    expect(part).toEqual(original);
  });

  it("opens and closes an untouched list without writing any path", () => {
    const { api, part } = panel();
    const before = JSON.stringify(part);
    expect(api.collect(part).changed).toBe(false);
    api.populate(entry, null);
    expect(api.changes()).toEqual([]);
    expect(JSON.stringify(part)).toBe(before);
  });

  it("selects the second bar in the current entry without marking the list edited", () => {
    const { api, part, slot } = panel();
    const populate = vi.spyOn(api, "populate");
    const edit = slot.querySelectorAll("li")[1]!.querySelectorAll("button").find(button => button.textContent === "Edit");
    expect(edit).toBeDefined();
    edit!.click();
    expect(populate).toHaveBeenCalledWith(entry, part, { row: 1 });
    expect(api.changes()).toEqual([]);
  });

  it("keeps a picked value and an inline label together through a move, add, remove and reload", () => {
    const value = entry + "/content/values-from-answers";
    const valuePath = path + ".$row.value";
    const { api, part, slot, document } = panel({
      [value]: { kind: "widget", widget: "value-ref", owns: [valuePath], covers: [value], config: { path: valuePath } },
    });
    const expected = structuredClone(part);
    const [, second, third] = expected.props.bars.items;
    const number = document.querySelector('[data-insp-widget-slot="value-ref"] input')!;
    click(slot, "Edit Value 2");
    expect(number.value).toBe("35");
    edit(number, "37.5");
    edit(slot.querySelectorAll("li")[1]!.querySelector("input")!, "Halfway");
    api.populate(entry, part, { row: 1 });
    expect(slot.querySelectorAll("li")[1]!.textContent).toContain("37.5");
    click(slot, "Move item 2 down");
    click(slot, "Remove item 1");
    click(slot, "+ Add bar");
    edit(slot.querySelectorAll("li")[2]!.querySelector("input")!, "New bar");
    click(slot, "Edit Value 3");
    expect(number.value).toBe("");
    edit(number, "12");
    const saved = api.collect(part);
    expect(saved.changed).toBe(true);
    expected.props.bars.items = [third!, { ...second!, value: { num: 37.5 }, label: "Halfway" }, { label: "New bar", value: { num: 12 } }];
    expect(JSON.stringify(saved.record)).toBe(JSON.stringify(expected));
    const reloaded = structuredClone(saved.record);
    api.populate(entry, reloaded);
    expect(slot.querySelectorAll("li").map(row => row.querySelector("input")!.value)).toEqual(["Finish", "Halfway", "New bar"]);
    expect(api.collect(reloaded)).toEqual({ changed: false, record: reloaded });
  });

  it("shows a saved variable and keeps unrecognised rows intact when another label changes", () => {
    const { api, slot } = listPanel(control, config);
    const template = barsPart();
    const known = { label: "Goal", value: { var: "answer:goal", format: "whole" } };
    const unknown = [null, ["old"], { legacy: true }, { label: 3 }, { value: { expression: "old" } },
      { value: { var: "answer:goal", unexpected: true } }];
    const part = { ...template, props: { ...template.props, bars: { ...template.props.bars, items: [known, ...unknown] } } };
    const bytes = JSON.stringify(part);
    api.populate(entry, part);
    const [first, ...rest] = slot.querySelectorAll("li");
    expect(first!.textContent).toContain("answer:goal");
    for (const row of rest) {
      expect(row.textContent).toContain("Custom (kept)");
      expect(row.querySelector("input")).toBeNull();
      expect(row.querySelectorAll("button").map(el => el.textContent)).not.toContain("Edit");
    }
    edit(first!.querySelector("input")!, "Revised");
    const sibling = { label: "Goal", value: { var: "calc:revised_goal", format: "whole" } };
    const scratch = { props: { bars: { items: [sibling, ...structuredClone(unknown)] } } };
    const mounted = slot as MiniNode & { inspectorMounted: { collect(scratch: unknown, slot: MiniNode, ctx: unknown): void } };
    mounted.inspectorMounted.collect(scratch, slot, { config, controlId: control, owner: "part" });
    expect(scratch.props.bars.items[0]).toBe(sibling);
    expect(sibling).toEqual({ label: "Revised", value: { var: "calc:revised_goal", format: "whole" } });
    expect(JSON.stringify(api.collect(part).record.props.bars.items)).toBe(JSON.stringify([{ ...known, label: "Revised" }, ...unknown]));
    expect(JSON.stringify(part)).toBe(bytes);
  });

  it("shows the quote's variable names without changing the saved references", async () => {
    const names = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      groups: [{ items: [{ id: "answer:goal", label: "Target weight" }, { id: "calc:score", label: "Sleep score" }] }],
    }));
    const { api, slot } = listPanel(control, config, {}, { quoteId: 24, fetch: names });
    const template = barsPart();
    const items = [{ label: "Goal", value: { var: "answer:goal" } }, { label: "Sleep", value: { var: "calc:score" } }];
    const part = { ...template, props: { ...template.props, bars: { ...template.props.bars, items } } };
    api.populate(entry, part);
    await vi.waitFor(() => expect(slot.textContent).toContain("Target weight"));
    expect(slot.textContent).toContain("Sleep score");
    expect(names.mock.calls.map(call => call[0])).toEqual(["/api/admin/leadgen/dyn/variables?quote_id=24"]);
    expect(api.changes()).toEqual([]);
    expect(api.collect(part)).toEqual({ changed: false, record: part });
  });

  it("keeps the parent row selected when the typed list path itself uses $row", () => {
    const { api, slot } = listPanel(control, { ...config, path: "children.$row." + path });
    const parent = { type: "Stack", children: [barsPart(), barsPart()] };
    const expected = structuredClone(parent);
    expected.children[1]!.props.bars.items.splice(1, 1);
    api.populate(entry, parent, { row: 1 });
    click(slot, "Remove item 2");
    expect(slot.querySelectorAll("li")).toHaveLength(2);
    expect(api.collect(parent)).toEqual({ changed: true, record: expected });
  });
});

it("edits review numbers inline, summarises pictures and rules, and adds independent blank rows", () => {
  const reviews = "part-reviews";
  const fields = [
    { key: "text", label: "Text", kind: "text" },
    { key: "stars", label: "Stars", kind: "num" },
    { key: "photo", label: "Picture", kind: "media" },
    { key: "conditional", label: "Show when", kind: "rule" },
  ] as const;
  const { api, slot } = listPanel(reviews + "/content/reviews", { mode: "values", path: "props.reviews", row: { fields } });
  const one = { text: "First", stars: 3.5, photo: "/media/2026/author.png?size=sm#avatar", name: " A ", verified: false,
    conditional: { when: "plan", op: "eq", value: "plus" } };
  const two = { text: "Second", name: "B" };
  const part = { type: "Reviews", props: { reviews: [one, two] } };
  api.populate(reviews, part);
  const [a, b] = slot.querySelectorAll("li");
  expect(a!.textContent).toContain("author.png");
  expect(a!.textContent).not.toContain("/media/");
  expect(a!.textContent).toContain("Has a rule");
  expect(b!.textContent).toContain("No picture");
  expect(b!.textContent).toContain("Always");
  expect(a!.querySelectorAll("button").filter(el => el.textContent === "Edit")).toHaveLength(2);
  const number = a!.querySelector('input[type="number"]')!;
  expect(number.value).toBe("3.5");
  edit(number, "");
  const { stars, ...cleared } = one;
  expect(api.collect(part).record.props.reviews).toEqual([cleared, two]);
  edit(number, String(stars));
  expect(api.collect(part).changed).toBe(false);
  edit(number, "4.5");
  click(slot, "+ Add review");
  click(slot, "+ Add review");
  edit(slot.querySelectorAll("li")[2]!.querySelector('input[type="text"]')!, "Third");
  expect(JSON.stringify(api.collect(part).record.props.reviews)).toBe(JSON.stringify([
    { ...one, stars: 4.5 }, two, { text: "Third" }, { text: "" },
  ]));
});

it("uses the Table's saved headings and preserves each cell's picked spans through edits and moves", () => {
  const table = "part-table";
  const { api, slot } = listPanel(table + "/content/rows", { mode: "values", path: "props.rows", row: { fields: [] } });
  const picked = { text: "{{v:goal}} kg", spans: { goal: { var: "answer:goal_weight", format: "whole" } } };
  const first = [{ text: "Weight" }, picked];
  const second = [{ text: "Steps" }, { text: "4000" }];
  const part = { type: "Table", props: { columns: ["Measure", "Goal"], rows: [first, second] } };
  const bytes = JSON.stringify(part);
  api.populate(table, part);
  const inputs = slot.querySelectorAll("input");
  expect(inputs.map(input => input.value)).toEqual(["Weight", "{{v:goal}} kg", "Steps", "4000"]);
  expect(inputs[1]!.getAttribute("aria-label")).toBe("Goal 1");
  edit(inputs[1]!, "{{v:goal}} kilograms");
  click(slot, "Move item 1 down");
  click(slot, "+ Add row");
  const saved = api.collect(part);
  expect(saved.record.props.rows).toEqual([second, [first[0], { ...picked, text: "{{v:goal}} kilograms" }], [{ text: "" }, { text: "" }]]);
  const issues: DynIssue[] = [];
  expect(readTableProps(saved.record.props, issues).rows).toEqual(saved.record.props.rows);
  expect(issues).toEqual([]);
  expect(JSON.stringify(part)).toBe(bytes);
});
