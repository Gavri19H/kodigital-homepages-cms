import { Script } from "node:vm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { groups as choiceLookGroups } from "../src/admin/leadgen/dynamic/l2/choice-look";
import * as slots from "../src/admin/leadgen/dynamic/slots";
import { studioDynClient } from "../src/admin/leadgen/dynamic/studio-slots";
import { registerInspectorWidget } from "../src/admin/leadgen/inspector/adapter";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import {
  entryForNode, inspectorBootstrapJson, inspectorClientScript, renderInspectorV2,
} from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { Binding, ScalarBinding, WidgetBinding } from "../src/admin/leadgen/inspector/types";
import { componentSeedTemplates } from "../src/admin/leadgen/ui-section-studio";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const label = "part-button/content/label";
const corners = "part-button/style/corners";
const look = "part-button/style/look";
const delay = "part-button/animation/extra-wait-before-it-starts";
const action = "part-button/action/on-tap";
const closePopup = "part-button/action/settings-for-the-chosen-action/also-close-the-pop-up";
const reportName = "part-button/action/name-in-reports";
const answers = "part-choice/content/answers";
const advanced = "part-button/content/advanced/raw-part-data";
const lookPath = "props.dyn.choice_look";
const choiceLook = choiceLookGroups[0]!;

type Part = { type: string; question_id: string; props?: Record<string, unknown>; [key: string]: unknown };
type WidgetImpl = {
  mount?(slot: MiniNode, ctx: Record<string, unknown>): void;
  populate?(record: Part, slot: MiniNode, ctx: Record<string, unknown>): void;
  collect?(record: Part, slot: MiniNode, ctx: Record<string, unknown>): void;
};
interface Client {
  widget(id: string, impl: WidgetImpl): void;
  select(node: Part | null): void;
  populate(entryId: string, node: Part): void;
  onInput(id: string): void;
  collect(record: Part): { record: Part; changed: boolean };
  seedNewPart(type: string): Record<string, unknown>;
}

function seed(type = "ContinueButton", id = "q_one"): Part {
  const template = componentSeedTemplates()[type];
  if (!template) throw new Error(`Missing Studio seed for ${type}`);
  return { ...template, type, question_id: id };
}

function scalar(path: string, options: Partial<ScalarBinding> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: "existing:" + path, ...options };
}

function widget(id: string, control: string, owns: string[], config?: WidgetBinding["config"]): WidgetBinding {
  return { kind: "widget", widget: id, covers: [control], owns, config };
}

const cornersBinding = scalar("design_overrides.corners", {
  valueMap: [{ option: "Square", stored: "square" }, { option: "Rounded", stored: "rounded" }, { option: "Pill", stored: "pill" }],
  absentOption: "Funnel default",
});

beforeAll(() => {
  registerInspectorWidget({ id: "test-choice-look", lane: "1", owns: [lookPath],
    source: { kind: "dyn-group", groupKey: choiceLook.key } });
  registerInspectorWidget({ id: "test-legacy", lane: "1", owns: ["props.x"],
    source: { kind: "legacy-dom", selector: "#old-editor", populate: "fillOldEditor", collect: "saveOldEditor" } });
  registerInspectorWidget({ id: "test-script", lane: "1", owns: ["props.first", "props.second"],
    source: {
      kind: "script", html: () => '<input data-test-script>',
      script: `window.__LG_INSPECTOR__.widget('test-script', {
        mount: function (slot, ctx) { island.mounts.push(ctx); },
        populate: function (record, slot, ctx) {
          slot.querySelector('input').value = record.props[ctx.config.key];
        },
        collect: function (scratch, slot, ctx) {
          island.collected.push(ctx.controlId);
          scratch.props[ctx.config.key] = slot.querySelector('input').value;
          scratch.props.unowned = 'must be discarded';
        }
      });`,
    } });
});
afterEach(() => { vi.restoreAllMocks(); });

function page(bindings: Record<string, Binding> = {}, options: { live?: boolean; legacyScript?: string } = {}) {
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([
    { lane: "3", entries: ["part-button", "part-choice"], bindings, pending: [] },
  ]);
  vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([
    { ContinueButton: "part-button", AutoAdvanceButton: "part-button", ButtonAnswerGroup: "part-choice" },
    { Visual: "part-ring-loader", "Visual:line": "part-line-chart" },
  ]);
  vi.spyOn(slots, "dynInspectorGroups").mockReturnValue([choiceLook]);
  const html = renderInspectorV2({ live: options.live ?? false, quoteId: 17, sectionPublicId: "section" });
  const document = miniDocument(`<main id="lg-studio-inspector"><div data-insp-legacy hidden>
    <div id="old-editor"><input id="legacy-input"></div></div>${html}</main>`);
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: Client; __LG_STUDIO_DYN__: {
    _groups: Record<string, { collect(node: Part, slot: MiniNode): void }>;
  } };
  const island = { selected: null as Part | null, mounts: [] as unknown[], collected: [] as string[] };
  const errors = vi.fn();
  new Script(`(function () {
    function selectedNode() { return island.selected; }
    ${options.legacyScript ?? ""}
    ${studioDynClient()!.script}
    ${inspectorClientScript()}
  }());`).runInNewContext({ window, document, island, console: { error: errors } });
  const client = window.__LG_INSPECTOR__;
  const panels = new Map(document.querySelectorAll("[data-insp-entry]").map(el => [el.getAttribute("data-insp-entry"), el]));
  const entry = (id: string) => panels.get(id)!;
  const field = (id: string) => entry(id.split("/")[0]!).querySelector(`[data-insp-control="${id}"]`)!;
  const input = (id: string) => field(id).querySelector("[data-insp-input]")!;
  function select(part: Part | null) {
    island.selected = part;
    client.select(part);
  }
  return { document, entry, field, input, client, select, island, window, errors };
}

describe("the shipped inspector in the Studio island", () => {
  it("renders every part's panels and tabs, and opens an untouched Studio seed without writing defaults", () => {
    const ui = page({ [label]: scalar("props.label", { seed: "drawn" }), [corners]: cornersBinding });
    const root = ui.document.querySelector(".lg-insp[data-insp-root]")!;
    expect(root.getAttribute("data-insp-live")).toBe("false");
    const parts = CATALOGUE.filter(e => e.kind === "part");
    const panels = root.querySelectorAll("[data-insp-entry]");
    expect(panels.map(el => el.getAttribute("data-insp-entry"))).toEqual(parts.map(e => e.id));
    for (const [index, panel] of panels.entries()) {
      expect(panel.hidden).toBe(true);
      expect(panel.querySelectorAll("section[data-insp-tab]").map(el => el.getAttribute("data-insp-tab"))).toEqual(["Content", "Style", "Animation", "Show when"]);
    }
    expect(ui.document.getElementById("lg-inspector-bootstrap")!.textContent).toBe(inspectorBootstrapJson());
    const boot = JSON.parse(inspectorBootstrapJson());
    expect(boot.entries["part-button"].controls).toContainEqual({ id: label, t: "text", label: "Label", options: [] });
    expect(boot.widgets).toContainEqual({ id: "test-choice-look", kind: "dyn-group", groupKey: choiceLook.key, owns: [lookPath] });
    expect(boot.widgets).toContainEqual({ id: "test-legacy", kind: "legacy-dom", selector: "#old-editor", owns: ["props.x"] });
    // Same inline-script token gate as leadgen-section-studio-ui.test.ts.
    expect(inspectorClientScript()).not.toMatch(/=>|\x60|\b(?:const|let|async|await)\b/);
    const node = seed();
    const before = JSON.stringify(node);
    ui.select(node);
    ui.client.populate("part-button", node);
    const button = ui.entry("part-button");
    expect(button.hidden).toBe(false);
    expect(ui.input(label).value).toBe("");
    expect(ui.field(corners).querySelector('[aria-pressed="true"]')!.textContent).toBe("Funnel default");
    button.querySelector('[data-insp-tab-btn="Style"]')!.click();
    expect(button.querySelector('[data-insp-tab="Style"]')!.hidden).toBe(false);
    expect(button.querySelector('[data-insp-tab="Content"]')!.hidden).toBe(true);
    expect(button.querySelector('[data-insp-tab-btn="Style"]')!.getAttribute("aria-selected")).toBe("true");
    expect(JSON.stringify(ui.client.collect(node).record)).toBe(before);
    expect(ui.client.collect(node).changed).toBe(false);
    ui.select(null);
    expect(button.hidden).toBe(true);
    expect(JSON.stringify(node)).toBe(before);
  });

  it("collects the clicked chip and commits only its path when switching parts", () => {
    const ui = page({ [corners]: cornersBinding, [label]: scalar("props.label") });
    const node = { ...seed(), design_overrides: { border: "kept" }, props: { label: "First" } };
    ui.select(node);
    ui.input(label).value = "programmatic";
    ui.document.getElementById("legacy-input")!.fire("input");
    expect(ui.client.collect(node)).toEqual({ record: node, changed: false });
    ui.field(corners).querySelector('[data-insp-option="Pill"]')!.click();
    const expected = { ...node, design_overrides: { border: "kept", corners: "pill" } };
    expect(ui.client.collect(node)).toEqual({ record: expected, changed: true });
    expect(node.design_overrides).toEqual({ border: "kept" });
    node.props.label = "From the canvas";
    expect(ui.client.collect(node).record.props).toEqual({ label: "From the canvas" });
    const next = seed("ContinueButton", "q_two");
    ui.select(next);
    expect(node).toEqual({ ...expected, props: { label: "From the canvas" } });
    expect(ui.input(label).value).toBe("");
    expect(ui.client.collect(next)).toEqual({ record: next, changed: false });
    ui.select(node);
    const options = ui.field(corners).querySelectorAll("[data-insp-option]");
    options.find(el => el.getAttribute("data-insp-option") === "Funnel default")!.click();
    expect(ui.client.collect(node).record.design_overrides).toEqual({ border: "kept" });
  });

  it("continues editing after the Studio installs a collected record in the component tree", () => {
    const ui = page({ [label]: scalar("props.label") });
    const node = { ...seed(), props: { label: "Original" } };
    ui.select(node);
    const input = ui.input(label);
    input.value = "Saved";
    input.fire("input");
    const saved = ui.client.collect(node).record;
    ui.island.selected = saved;
    input.value = "Original";
    input.fire("input");
    expect(ui.client.collect(saved)).toEqual({ record: node, changed: true });
    ui.select(seed("ContinueButton", "q_next"));
    expect(saved).toEqual(node);
    expect(ui.client.collect(ui.island.selected!).changed).toBe(false);
  });

  it("reads native input and change events for text, selects, scaled numbers and checkboxes", () => {
    const ui = page({
      [label]: scalar("props.label"),
      [action]: scalar("props.action", { valueMap: [
        { option: "Go to the next screen", stored: "next" }, { option: "Open a link", stored: "link" },
      ] }),
      [delay]: scalar("props.delayMs", { number: { scale: 1000 } }),
      [closePopup]: scalar("props.closePopup"),
    });
    const node = { ...seed(), props: { label: "Continue", action: "next", delayMs: 1500, closePopup: true } };
    ui.select(node);
    expect([ui.input(label).value, ui.input(action).value, ui.input(delay).value, ui.input(closePopup).checked])
      .toEqual(["Continue", "Go to the next screen", "1.5", true]);
    ui.input(label).value = "  Link  ";
    ui.input(label).fire("input");
    ui.input(action).value = "Open a link";
    ui.input(action).fire("change");
    ui.input(delay).value = "0";
    ui.input(delay).fire("input");
    ui.input(closePopup).checked = false;
    ui.input(closePopup).fire("change");
    expect(ui.client.collect(node)).toEqual({
      record: { ...node, props: { label: "  Link  ", action: "link", delayMs: 0, closePopup: false } }, changed: true,
    });
  });

  it("mounts the real choice_look HTML and collects its controls through the Studio group registry", () => {
    const ui = page({ [answers]: widget("test-choice-look", answers, [lookPath]) });
    const slot = ui.field(answers).querySelector('[data-insp-widget-slot="test-choice-look"]')!;
    expect(slot.getAttribute("data-insp-covers")).toBe(answers);
    expect(ui.document.querySelector("#lg-studio-inspector .lg-dyn-group")).toBeNull();
    const group = ui.window.__LG_STUDIO_DYN__._groups[choiceLook.key]!;
    const collect = vi.spyOn(group, "collect");
    const node = { ...seed("ButtonAnswerGroup"), props: { label: "Pick", dyn: {
      choice_look: { label: "hidden", phone_cols: 1 }, another_setting: { keep: true },
    } } };
    const before = JSON.stringify(node);
    ui.select(node);
    const cols = slot.querySelector('[data-l2="look-phone-cols"]')!;
    expect(cols.value).toBe("1");
    expect(slot.querySelector('[data-l2="look-label"]')!.value).toBe("hidden");
    expect(ui.client.collect(node).changed).toBe(false);
    expect(collect).not.toHaveBeenCalled();
    cols.value = "2";
    cols.fire("change");
    const expected = structuredClone(node);
    expected.props.dyn.choice_look.phone_cols = 2;
    expect(ui.client.collect(node)).toEqual({ record: expected, changed: true });
    expect(collect).toHaveBeenCalledOnce();
    expect(JSON.stringify(node)).toBe(before);
  });

  it("rolls back a group's partial write on throw and can collect the edit on retry", () => {
    const ui = page({ [answers]: widget("test-choice-look", answers, [lookPath]) });
    const node = { ...seed("ButtonAnswerGroup"), props: { dyn: { choice_look: { phone_cols: 1 } } } };
    ui.select(node);
    const cols = ui.field(answers).querySelector('[data-l2="look-phone-cols"]')!;
    cols.value = "2";
    cols.fire("input");
    vi.spyOn(ui.window.__LG_STUDIO_DYN__._groups[choiceLook.key]!, "collect").mockImplementationOnce(scratch => {
      scratch.props = { dyn: { choice_look: { partial: true } } };
      throw new Error("Incomplete group");
    });
    // W0 review m6/m7: a partial collection must stop Save and name the control.
    expect(() => ui.client.collect(node)).toThrow("Could not save “Answers”.");
    // contract N3, W0F-6
    expect(ui.field(answers).querySelector('[role="alert"]')?.textContent).toBe("Could not save “Answers”. Incomplete group.");
    expect(ui.errors).toHaveBeenCalledOnce();
    expect(ui.client.collect(node)).toEqual({
      record: { ...node, props: { dyn: { choice_look: { phone_cols: 2 } } } }, changed: true,
    });
  });

  it("moves legacy DOM, calls island-local functions and discards their unowned writes even during a selection change", () => {
    const ui = page({ [advanced]: widget("test-legacy", advanced, ["props.x", "props.y"]) }, {
      legacyScript: `
      function fillOldEditor(node) { document.getElementById('legacy-input').value = node.props.x; }
      function saveOldEditor() {
        var node = selectedNode();
        node.props.x = document.getElementById('legacy-input').value;
        node.props.y = 'unowned';
        delete node.question_id;
        node.children = [];
      }`,
    });
    const block = ui.document.getElementById("old-editor")!;
    const input = ui.document.getElementById("legacy-input")!;
    const slot = ui.field(advanced).querySelector('[data-insp-widget-slot="test-legacy"]')!;
    expect(slot.children).toHaveLength(0);
    const node = { ...seed(), props: { x: "first", y: "keep" }, children: [seed("ButtonAnswerGroup", "q_child")] };
    const original = JSON.stringify(node);
    const children = node.children;
    ui.select(node);
    expect(block.parentNode).toBe(slot);
    expect(input.value).toBe("first");
    input.value = "edited";
    input.fire("input");
    const expected = { ...node, props: { x: "edited", y: "keep" } };
    expect(ui.client.collect(node)).toEqual({ record: expected, changed: true });
    expect(JSON.stringify(node)).toBe(original);
    const next = { ...seed("ContinueButton", "q_next"), props: { x: "second", y: "also kept" } };
    // selectComponent repaints the old inspector before calling V2's select.
    input.value = next.props.x;
    ui.select(next);
    expect(node).toEqual(expected);
    expect(node.children).toBe(children);
    expect(input.value).toBe("second");
    expect(ui.client.collect(next)).toEqual({ record: next, changed: false });
  });

  it("mounts a script widget once per slot and collects the touched instance with its own config", () => {
    const ui = page({
      [label]: widget("test-script", label, ["props.first"], { key: "first" }),
      [advanced]: widget("test-script", advanced, ["props.second"], { key: "second" }),
    });
    const node = { ...seed(), props: { first: "one", second: "two" } };
    ui.select(node);
    ui.client.populate("part-button", node);
    expect(ui.island.mounts).toEqual([label, advanced].map((id, i) => ({
      owner: "part", live: false, quoteId: 17, controlId: id, config: { key: i ? "second" : "first" },
    })));
    const input = ui.field(advanced).querySelector("[data-test-script]")!;
    expect(input.value).toBe("two");
    input.value = "saved";
    input.fire("change");
    expect(ui.client.collect(node)).toEqual({ record: { ...node, props: { first: "one", second: "saved" } }, changed: true });
    expect(ui.island.collected).toEqual([advanced]);
  });

  it("passes custom values and live lock fields to their widgets and preserves both until an operator edit", () => {
    const ui = page({
      [corners]: cornersBinding,
      [reportName]: scalar("question_key", { lock: { when: "live", fields: ["question_key"] } }),
    }, { live: true });
    const custom = vi.fn((_node: Part, field: MiniNode) => {
      const chip = ui.document.createElement("button");
      chip.textContent = "Custom (kept)";
      field.appendChild(chip);
    });
    const lock = vi.fn();
    ui.client.widget("custom-kept", { populate: custom });
    ui.client.widget("lock", { populate: lock });
    const node = { ...seed(), question_key: "original_key", design_overrides: { corners: { custom_px: 7 } } };
    const before = JSON.stringify(node);
    ui.select(node);
    expect(custom).toHaveBeenCalledWith(node, ui.field(corners), { controlId: corners, value: { custom_px: 7 } });
    expect(lock).toHaveBeenCalledWith(node, ui.field(reportName), { controlId: reportName, path: "question_key", fields: ["question_key"] });
    expect(ui.input(reportName).disabled).toBe(true);
    ui.input(reportName).value = "proposed_key";
    ui.client.onInput(reportName);
    expect(ui.client.collect(node)).toEqual({ record: node, changed: false });
    expect(JSON.stringify(node)).toBe(before);
    ui.field(corners).querySelector('[data-insp-option="Square"]')!.click();
    expect(ui.client.collect(node)).toEqual({ record: { ...node, design_overrides: { corners: "square" } }, changed: true });
    ui.client.onInput("unlock:question_key");
    ui.input(reportName).removeAttribute("disabled");
    ui.input(reportName).fire("input");
    expect(ui.client.collect(node).record.question_key).toBe("proposed_key");
    ui.select(seed("ContinueButton", "q_next"));
    expect(ui.input(reportName).disabled).toBe(true);
    expect(ui.field(corners).textContent).not.toContain("Custom (kept)");
  });

  it("resolves type and kind consistently and seeds only new props, with mapped drawings and fresh explicit values", () => {
    const literal = { text: "</script><b>", flags: [false, 0] };
    const ui = page({
      [label]: scalar("props.label", { seed: "drawn" }),
      [look]: scalar("props.dyn.look", { seed: "drawn", valueMap: [{ option: "Filled", stored: "solid" }] }),
      [closePopup]: scalar("props.config", { seed: { value: literal }, forTypes: ["ContinueButton"] }),
      [corners]: { ...cornersBinding, path: "props.corners", seed: "drawn" },
    });
    for (const [node, expected] of [
      [{ type: "Visual", props: { kind: "line" } }, "part-line-chart"],
      [{ type: "Visual", props: { kind: "older" } }, "part-ring-loader"],
      [{ type: "Visual" }, "part-ring-loader"],
      [{ type: "ButtonAnswerGroup" }, "part-choice"],
      [{ type: "Retired" }, "part-older"],
      [{ type: "constructor" }, "part-older"],
    ] as const) {
      expect(entryForNode(node)).toBe(expected);
      ui.select({ ...node, question_id: "q_resolve" });
      expect(ui.entry(expected).hidden).toBe(false);
    }
    expect(entryForNode({ type: "" })).toBeNull();
    expect(entryForNode(null!)).toBeNull();
    expect(inspectorBootstrapJson()).not.toContain("</script>");
    const fresh = ui.client.seedNewPart("ContinueButton");
    expect(fresh).toEqual({ label: "Continue", dyn: { look: "solid" }, config: literal });
    (fresh.config as typeof literal).flags.pop();
    expect(ui.client.seedNewPart("ContinueButton").config).toEqual(literal);
    expect(ui.client.seedNewPart("AutoAdvanceButton")).toEqual({ label: "Continue", dyn: { look: "solid" } });
    expect(ui.client.seedNewPart("ButtonAnswerGroup")).toEqual({});
    expect(ui.client.seedNewPart("Retired")).toEqual({});
  });
});
