import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { Binding, Owner, ReadOnlyBinding, ScalarBinding } from "../src/admin/leadgen/inspector/types";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const button = "part-button";
const choice = "part-choice";
const label = button + "/content/label";
const smallLine = button + "/content/small-line-under-the-label";
const timeline = button + "/animation/how-it-appears";
const starts = button + "/animation/starts";
const wait = button + "/animation/extra-wait-before-it-starts";
const attention = button + "/animation/keeps-drawing-attention";
const nudge = button + "/style/more-style/fine-tune-position-up-to-48-px-each-way";
const looks = button + "/content/advanced/saved-looks";
const answers = choice + "/content/answers";
const otherList = choice + "/content/other-list-1-50-answers";
const help = choice + "/content/help-line-under-the-answers";
const otherLabel = choice + "/content/other-label";

type Part = { type: string; question_id: string; props?: Record<string, unknown>;
  choices?: { label: string; value: string }[]; design_overrides?: object };
type Context = { controlId: string; owner: Owner; row?: number; studio?: object };
type WidgetContext = Context & { covered: Record<string, MiniNode> };
interface Client {
  populate(entry: string, record: object | null, target?: { owner?: Owner; row?: number }): void;
  collect(record: object): { record: object; changed: boolean };
  collectOwners(): unknown[];
  changes(): { control: string; path: string }[];
  widget(name: string, impl: {
    mount?(slot: MiniNode, ctx: WidgetContext): void;
    populate?(record: Part, slot: MiniNode, ctx: WidgetContext): void;
    collect?(record: Part, slot: MiniNode, ctx: WidgetContext): void;
  }): void;
  action(name: string, fn: (ctx: Context & { record: object; caption: string }) => void): void;
  readonly(describe: string, fn: (record: Part, ctx: Context) => string | { rows: string[][] }): void;
  records(owner: Owner, provider: { label: string; read(): object | null; write(): void }): void;
  textFields(): MiniNode[];
  on(event: "populate", fn: () => void): void;
  studio?: object;
}

function section(id: number) {
  const rows: { id: number; content_json: string }[] = JSON.parse(readFileSync(copy, "utf8"));
  return rows.find(item => item.id === id)!;
}

function part(sectionId: number, index: number): Part {
  return JSON.parse(section(sectionId).content_json).components[index];
}

function page(entries: string[], bindings: Record<string, Binding>) {
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ lane: "1", entries, bindings, pending: [] }]);
  const html = renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries });
  const document = miniDocument(html);
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: Client };
  new Script(inspectorClientScript()).runInNewContext({ document, window });
  const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  const input = (id: string) => field(id).querySelector("[data-insp-input]")!;
  return { client: window.__LG_INSPECTOR__, document, field, input, html };
}

function untouched(client: Client, record: object, original: string) {
  const result = client.collect(record);
  expect(result.changed).toBe(false);
  expect(JSON.stringify(result.record)).toBe(original);
  expect(JSON.stringify(record)).toBe(original);
  expect(client.changes()).toEqual([]);
  expect(client.collectOwners()).toEqual([]);
}

function scalar(path: string): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: "existing:" + path };
}

function readOnly(describe: string, path?: string, owner?: Owner): ReadOnlyBinding {
  return { kind: "readonly", source: "computed", describe, path, owner };
}

afterEach(() => { vi.restoreAllMocks(); });

describe.skipIf(!existsSync(copy) && process.env.REQUIRE_LIVE_COPY !== "1")("C4 and C5 on the live section copy", () => {
  it("draws all three std timeline siblings enabled and attributes Pulse to the timeline", () => {
    const ui = page([button], std(button));
    const node = part(21, 6);
    const original = JSON.stringify(node);
    const mount = vi.fn();
    const populate = vi.fn();
    const collect = vi.fn((scratch: Part, _slot: MiniNode, ctx: WidgetContext) => {
      const selected = ctx.covered[attention]!.querySelector('[aria-pressed="true"]')?.textContent;
      if (selected === "Pulse") scratch.props!.dyn = { motion: { loop: "pulse" } };
      scratch.props!.label = "outside the timeline's owns";
    });
    ui.client.widget("timeline", { mount, populate, collect });
    ui.client.populate(button, node);
    const ids = [starts, wait, attention];
    expect(ids.filter(id => ui.field(id).hasAttribute("data-insp-pending"))).toEqual([]);
    for (const id of ids) {
      const field = ui.field(id);
      expect(field.getAttribute("data-insp-covered-by")).toBe(timeline);
      expect(field.querySelector("[disabled], [data-insp-pending-note]")).toBeNull();
      expect(field.textContent).not.toContain("Not available yet");
    }
    expect(ui.field(starts).querySelectorAll("button").map(el => el.textContent))
      .toEqual(["With the section timing", "When the part above finishes", "When scrolled into view"]);
    expect(ui.input(wait).getAttribute("type")).toBe("number");
    expect(ui.field(attention).querySelectorAll("button").map(el => el.textContent)).toEqual(["No", "Pulse", "Shine", "Float"]);
    expect(ui.document.querySelectorAll('[data-insp-widget-slot="timeline"]')).toHaveLength(1);
    for (const id of ids) {
      expect(mount.mock.calls[0]![1].covered[id]).toBe(ui.field(id));
      expect(populate.mock.calls[0]![2].covered[id]).toBe(ui.field(id));
    }
    untouched(ui.client, node, original);
    expect(collect).not.toHaveBeenCalled();
    ui.document.querySelector('[data-insp-tab-btn="Animation"]')!.click();
    const pulse = ui.field(attention).querySelector('[data-insp-option="Pulse"]')!;
    pulse.click();
    expect(pulse.getAttribute("aria-pressed")).toBe("true");
    expect(ui.client.collect(node)).toEqual({
      record: { ...node, props: { ...node.props, dyn: { motion: { loop: "pulse" } } } }, changed: true,
    });
    expect(ui.client.changes().map(({ control, path }) => [control, path])).toEqual([[timeline, "props.dyn.motion"]]);
    expect(JSON.stringify(node)).toBe(original);
  });

  it("routes covered input, change and button clicks from nested groups to the available owner", () => {
    const nested = button + "/action/settings-for-the-chosen-action/link-on-iphone";
    const slot = button + "/action/on-tap";
    const ui = page([button], {
      [slot]: { kind: "widget", widget: "list", covers: [slot, nested, looks], owns: ["props.label"], owner: "part" },
    });
    const primary = section(21);
    const original = JSON.stringify(primary);
    const node = part(21, 6);
    const partBytes = JSON.stringify(node);
    const collect = vi.fn((scratch: Part, _slot: MiniNode, ctx: WidgetContext) => {
      const value = ctx.covered[nested]!.querySelector("input")!.value;
      if (value) scratch.props!.label = value;
      else delete scratch.props!.label;
    });
    ui.client.widget("list", { collect });
    ui.client.populate(button, primary, { owner: "section" });
    expect(ui.field(nested).getAttribute("data-insp-covered-by")).toBe(slot);
    expect(ui.input(nested).hasAttribute("disabled")).toBe(true);
    ui.input(nested).fire("input");
    untouched(ui.client, primary, original);
    const write = vi.fn();
    ui.client.records("part", { label: "Part", read: () => node, write });
    expect(ui.input(nested).hasAttribute("disabled")).toBe(false);
    expect(collect).not.toHaveBeenCalled();
    ui.input(nested).value = "draft";
    ui.input(nested).fire("input");
    expect(ui.client.collectOwners()).toEqual([{ owner: "part", paths: ["props.label"], changed: true,
      record: { ...node, props: { label: "draft" } } }]);
    expect(ui.client.changes()[0]?.control).toBe(slot);
    ui.input(nested).value = "";
    ui.input(nested).fire("change");
    expect(ui.client.collectOwners()).toEqual([{ owner: "part", paths: ["props.label"], changed: true,
      record: { ...node, props: {} } }]);
    ui.input(nested).value = String(node.props!.label);
    ui.field(looks).querySelector("button")!.click();
    untouched(ui.client, primary, original);
    expect(JSON.stringify(node)).toBe(partBytes);
    expect(write).not.toHaveBeenCalled();
  });

  it("dispatches a registered action once with the active record and leaves unavailable actions inert", () => {
    const ui = page([button, choice], { ...std(button), [looks]: { kind: "action", action: "look-save" } });
    const node = part(21, 6);
    const original = JSON.stringify(node);
    const studio = { state: () => ({}) };
    ui.client.studio = studio;
    ui.client.populate(button, node);
    const arrow = ui.field(nudge).querySelector("button")!;
    const unavailable = ui.field(looks).querySelector("button")!;
    // X3: no excuse title is served or set on an action button; an unhandled action stays inert.
    expect(unavailable.getAttribute("title")).toBeNull();
    const handler = vi.fn();
    ui.client.action("nudge", handler);
    expect(arrow.getAttribute("title")).toBeNull();
    unavailable.click();
    expect(handler).not.toHaveBeenCalled();
    arrow.click();
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0]![0]).toEqual({ controlId: nudge, caption: "← 4 px", owner: "part", record: node, row: undefined, studio });
    expect(handler.mock.calls[0]![0].record).toBe(node);
    untouched(ui.client, node, original);
    const owner = section(21);
    const sectionBytes = JSON.stringify(owner);
    ui.client.populate(button, owner, { owner: "section", row: 0 });
    arrow.click();
    expect(handler.mock.calls[1]![0]).toMatchObject({ owner: "section", row: 0 });
    expect(handler.mock.calls[1]![0].record).toBe(owner);
    untouched(ui.client, owner, sectionBytes);
    ui.client.populate(choice, node);
    arrow.click();
    expect(handler).toHaveBeenCalledTimes(2);
    untouched(ui.client, node, original);
  });

  it("displays stored row values, JSON objects and array counts from the right owners", () => {
    const partId = choice + "/content/advanced/part-id";
    const saveAs = choice + "/action/save-the-answer-as";
    const ui = page([choice], {
      [help]: readOnly("Selected answer", "choices.$row.label"), [otherLabel]: readOnly("Answer count", "choices"),
      [saveAs]: readOnly("Appearance", "design_overrides"), [partId]: readOnly("question_id", "props.label", "section"),
    });
    const node = part(12, 2);
    const original = JSON.stringify(node);
    const write = vi.fn();
    ui.client.records("section", { label: "Section", read: () => ({ props: { label: "From the section" } }), write });
    ui.client.populate(choice, node, { row: 1 });
    expect(ui.input(help).value).toBe("$10,000-$50,000");
    expect(ui.input(otherLabel).value).toBe("5");
    expect(ui.input(saveAs).value).toBe(JSON.stringify(node.design_overrides));
    expect(ui.input(partId).value).toBe("From the section");
    expect(ui.input(partId).hasAttribute("data-insp-record-id")).toBe(false);
    ui.input(help).fire("change");
    ui.client.records("section", { label: "Section", read: () => null, write });
    expect(ui.input(partId).value).toBe("");
    untouched(ui.client, node, original);
    expect(write).not.toHaveBeenCalled();
  });

  it("shows provider text and rows, replacing old rows and keeping cell values as text", () => {
    const ui = page([choice], { [answers]: readOnly("Answer rows"), [otherList]: readOnly("Answer list"),
      [help]: readOnly("Current answer"), [otherLabel]: readOnly("Stored label", "choices.$row.label") });
    const node = part(12, 2);
    const original = JSON.stringify(node);
    const rows = (record: Part, ctx: Context) => ({
      rows: record.choices!.slice(ctx.row).map(answer => [answer.label, answer.value]),
    });
    ui.client.readonly("Answer rows", rows);
    ui.client.readonly("Answer list", (record, ctx) => ({ rows: [[record.choices![ctx.row!]!.label]] }));
    ui.client.readonly("Current answer", (record, ctx) => record.choices![ctx.row!]!.value);
    const overridden = vi.fn(() => "Ignore provider when a path is bound");
    ui.client.readonly("Stored label", overridden);
    ui.client.populate(choice, node, { row: 1 });
    expect(ui.field(answers).querySelector("tbody")!.children.map(tr => tr.children.map(td => td.textContent)))
      .toEqual(rows(node, { controlId: answers, owner: "part", row: 1 }).rows);
    expect(ui.field(otherList).querySelector("li")?.textContent).toBe("$10,000-$50,000");
    expect(ui.input(help).value).toBe("30000");
    ui.client.readonly("Answer rows", () => ({ rows: [["<b>Literal text</b>"]] }));
    ui.client.populate(choice, node, { row: 4 });
    expect(ui.field(answers).querySelectorAll("tbody td").map(cell => cell.textContent)).toEqual(["<b>Literal text</b>"]);
    expect(ui.field(answers).querySelector("b")).toBeNull();
    expect(ui.input(help).value).toBe("250000");
    expect(overridden).not.toHaveBeenCalled();
    untouched(ui.client, node, original);
  });

  it("lists editable text and textarea inputs only while visible, and emits once per populate", () => {
    const headline = "part-headline/content/headline";
    const nested = button + "/action/settings-for-the-chosen-action/link-on-iphone";
    const ui = page([button, "part-headline"], { ...std(button), [label]: scalar("props.label"),
      [smallLine]: readOnly("Label", "props.label"), [nested]: scalar("props.url"), [headline]: scalar("props.text") });
    const node = part(21, 6);
    const original = JSON.stringify(node);
    const populated = vi.fn(() => {
      const fields = ui.client.textFields();
      if (fields[0]) {
        fields[0].value = "Programmatic populate";
        fields[0].fire("input");
      }
      return fields;
    });
    ui.client.on("populate", populated);
    expect(ui.client.textFields()).toEqual([]);
    ui.client.populate(button, node);
    expect(populated).toHaveBeenCalledTimes(1);
    expect(populated.mock.results[0]!.value).toEqual([ui.input(label)]);
    const group = ui.field(nested).closest("details")!;
    // The row stands in Content too, in a closed group: opened, it is listed beside the label.
    group.removeAttribute("open");
    expect(ui.client.textFields()).toEqual([ui.input(label)]);
    group.setAttribute("open", "");
    expect(ui.client.textFields()).toEqual([ui.input(label), ui.input(nested)]);
    untouched(ui.client, node, original);
    const heading = part(21, 0);
    const headingBytes = JSON.stringify(heading);
    ui.client.populate("part-headline", heading);
    ui.client.populate("part-headline", heading);
    expect(populated).toHaveBeenCalledTimes(3);
    expect(ui.client.textFields()).toEqual([ui.input(headline)]);
    expect(ui.input(headline).tagName).toBe("TEXTAREA");
    expect(ui.document.querySelector("[data-inspector-field]")).toBeNull();
    untouched(ui.client, heading, headingBytes);
    ui.client.populate(button, null);
    expect(populated).toHaveBeenCalledTimes(4);
    expect(ui.client.textFields()).toEqual([]);
  });

  it("keeps an unbound catalogue row byte-identical beside live covered rows", () => {
    const ui = page([button], std(button));
    // Keep the exact pending markup and attribute order with the T115 display label.
    const expected = '<div class="form-group lg-inspector-field lg-insp-control" data-insp-control="' + smallLine
      + '" data-insp-type="text" data-insp-pending aria-disabled="true"><span class="form-label">Under label</span>'
      + '<input class="form-input" type="text" data-insp-input aria-label="Under label" disabled value="">'
      + '<span class="form-help" data-insp-pending-note>Not available yet</span></div>';
    expect(ui.html).toContain(expected);
    const node = part(21, 6);
    const original = JSON.stringify(node);
    ui.client.populate(button, node);
    ui.input(smallLine).fire("input");
    untouched(ui.client, node, original);
  });
});
