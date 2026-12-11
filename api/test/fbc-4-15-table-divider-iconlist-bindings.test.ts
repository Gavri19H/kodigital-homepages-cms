import { existsSync, readFileSync } from "node:fs";
import { runInNewContext, Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-content";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { flattenComponents, validateSectionContent, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

const table = "part-table";
const divider = "part-divider";
const icons = "part-iconlist";
const entries = [table, divider, icons];

function savedTable() {
  return { type: "Table", question_id: "measurements", props: {
    columns: ["Measure", "First", "Second", "Third", "Final"], heading_row: true,
    rows: [[{ text: "Weight" }, { text: "87" }, { text: "85" }, { text: "82" },
      { text: "{{v:goal}} kg", spans: { goal: { var: "answer:goal_weight", format: "whole" } } }]],
    look: "lines", last_column: "accent", rows_appear: "one_by_one",
  } };
}
function savedDivider() {
  return { type: "Spacer", question_id: "rule", props: {
    variant: "line", size: "m", dyn: { motion: { line_draws: "left", start: "scroll", delay_s: 0.25 } },
  } };
}
function savedIcons() {
  return { type: "TextBlock", question_id: "benefits", props: {
    role: "body", text: "First benefit\nSecond benefit",
    dyn: { motion: { enter: "slide" }, icon_list: {
      items: [{ icon: { kind: "emoji", emoji: "🌙" }, title: "Sleep", line: "Rest well" },
        { title: "Walk", icon: { kind: "picture", media: "pictures/walk.webp" } }],
      ticks: "tick_one_one", colour: "brand_secondary", icon_size: "large", columns_phones: 2,
    } },
  } };
}
type Part = { type: string; props?: Record<string, unknown> };
interface Inspector {
  select(record: Part): void;
  collect<T extends Part>(record: T): { changed: boolean; record: T };
  changes(): { path: string }[];
  collectOwners(): unknown[];
  seedNewPart(type: string): Record<string, unknown>;
}

let panels: string;
let client: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  panels = renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries });
  client = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
});

function valid(record: unknown) {
  expect(validateSectionContent({ components: [record] }).errors).toEqual([]);
}
function unexpected(id: string): never { throw new Error("Unexpected control or widget read: " + id); }
function open(record: Part, entry: string) {
  valid(record);
  expect(entryForNode(record)).toBe(entry);
  const bytes = JSON.stringify(record);
  const document = miniDocument("<body>" + panels + "</body>");
  const api: Inspector = client.runInNewContext({ document, window: { confirm: () => true } });
  api.select(record);
  const panel = document.querySelector('[data-insp-entry="' + entry + '"]')!;
  expect(panel.hidden).toBe(false);
  expect(JSON.stringify(record)).toBe(bytes);
  expect(api.changes()).toEqual([]);
  expect(api.collectOwners()).toEqual([]);
  for (const result of [api.collect(record), collect(load(record, { live: true }), spec.bindings, unexpected, unexpected)]) {
    expect(result.changed).toBe(false);
    expect(JSON.stringify(result.record)).toBe(bytes);
  }
  return { api, field: (suffix: string) => panel.querySelector('[data-insp-control="' + entry + "/" + suffix + '"]')! };
}
function pick(field: MiniNode, option: string) {
  const button = field.querySelectorAll("[data-insp-option]").find(item => item.getAttribute("data-insp-option") === option);
  expect(button, option).toBeDefined();
  button!.click();
}
function applyRawProps(field: MiniNode, original: Part, patch: Record<string, unknown>) {
  field.querySelector("[data-raw-edit]")!.click();
  const editor = field.querySelector("[data-raw-editor]")!;
  const shown: Part = JSON.parse(editor.value);
  expect(shown).toEqual(original);
  editor.value = JSON.stringify({ ...shown, props: { ...shown.props, ...patch } });
  editor.fire("input");
  field.querySelector("[data-raw-apply]")!.click();
}
function change(record: Part, id: string, option: string) {
  const state = load(record, { live: true });
  touch(state, id);
  return collect(state, spec.bindings, control => control === id ? option : unexpected(control), unexpected);
}
function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => control.items ? leaves(control.items) : control.t === "note" ? [] : [control]);
}

describe.each([
  { entry: table, make: savedTable }, { entry: divider, make: savedDivider }, { entry: icons, make: savedIcons },
])("$entry", ({ entry, make }) => {
  it("claims every catalogue control exactly once, including standard widgets and named deferrals", () => {
    expect(SPEC_FILES.filter(file => file.entries.includes(entry))).toEqual([spec]);
    const drawn = leaves(CATALOGUE.find(item => item.id === entry)!.controls).map(control => control.id);
    const claimed: string[] = [];
    const standard = std(entry);
    for (const [id, binding] of Object.entries(standard)) expect(spec.bindings[id], id).toEqual(binding);
    for (const [id, binding] of Object.entries(spec.bindings)) {
      if (!id.startsWith(entry + "/")) continue;
      claimed.push(id);
      if (binding.kind === "widget") claimed.push(...binding.covers.filter(covered => covered !== id));
      if (binding.kind !== "scalar" || binding.key.startsWith("existing:")) continue;
      const key = ALL_KEYS.find(def => def.id === binding.key);
      expect(key?.path, id).toBe(binding.path);
      expect(binding.owner).toBe("part");
      if (key!.record !== "part") {
        expect(key!.record).toBe("part-type:Table");
        expect(binding.forTypes).toEqual(["Table"]);
      }
      // Slice P06: a drawn start that the absent value already draws (Thin, Full) is not written on a new part.
      const drawnIsAbsent = key!.drawnStart !== undefined && key!.drawnStart === binding.absentOption;
      if (!Object.hasOwn(standard, id) && !drawnIsAbsent) expect(binding.seed).toBe(key!.drawnStart === undefined ? undefined : "drawn");
    }
    const pending = spec.pending.filter(id => id.startsWith(entry + "/"));
    for (const id of pending) expect(spec.pendingReasons?.[id], id).toMatch(/^NEEDS: /);
    expect(Object.keys(PENDING_CONTROLS).filter(id => id.startsWith(entry + "/")).sort()).toEqual([...pending].sort());
    expect([...claimed, ...pending].sort()).toEqual(drawn.sort());
  });

  it("opens the validated stored node without writing a seed or changing its JSON", () => {
    open(make(), entry);
  });
});

it("opens the live-copy Spacers and keeps ordinary TextBlocks in their own inspector", () => {
  const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
  const fixture = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
  const sections: { content_json: string }[] = JSON.parse(readFileSync(existsSync(liveCopy) ? liveCopy : fixture, "utf8"));
  const spacers = sections.flatMap(row => flattenComponents((JSON.parse(row.content_json) as LeadgenSectionContent).components))
    .filter(part => part.type === "Spacer");
  expect(spacers.length).toBeGreaterThan(0);
  for (const spacer of spacers) open(spacer, divider);
  expect(entryForNode({ type: "TextBlock", props: { role: "body", text: "Introduction" } })).toBe("part-text");
  expect(entryForNode({ type: "TextBlock" })).toBe("part-text");
});

it("edits one Table style path and removes only rows_appear when all rows appear together", () => {
  const node = savedTable();
  const ui = open(node, table);
  const striped = { ...node, props: { ...node.props, look: "striped" } };
  const changed = change(node, table + "/style/look", "Striped");
  expect(changed).toEqual({ changed: true, paths: ["props.look"], record: striped });
  pick(ui.field("style/look"), "Striped");
  expect(ui.api.collect(node)).toEqual({ changed: true, record: striped });
  const { rows_appear, ...props } = striped.props;
  expect(rows_appear).toBe("one_by_one");
  pick(ui.field("animation/rows-appear"), "All at once");
  const edited = ui.api.collect(node).record;
  expect(edited).toEqual({ ...node, props });
  valid(edited);
});

it("seeds only new Tables and restores the difference between absent headings and saved blank headings", () => {
  const bare = { type: "Table", question_id: "fresh" };
  for (const node of [bare, { ...bare, props: { columns: ["", ""] } }]) {
    const ui = open(node, table);
    expect(ui.api.seedNewPart("Table")).toEqual({ look: "card", text_size: "medium", alignment: "left" });
    const inputs = ui.field("content/column-headings").querySelectorAll("input");
    expect(inputs.map(input => input.value)).toEqual(["", ""]);
    const heading = inputs[1]!;
    heading.value = "Goal";
    heading.fire("input");
    const edited = ui.api.collect(node);
    expect(edited).toEqual({ changed: true, record: { ...node, props: { columns: ["", "Goal"] } } });
    valid(edited.record);
    heading.value = "";
    heading.fire("input");
    const restored = ui.api.collect(node);
    expect(restored.changed).toBe(false);
    expect(JSON.stringify(restored.record)).toBe(JSON.stringify(node));
  }
});

it("restores the original heading storage when a column edit is undone after switching parts", () => {
  const bare = { type: "Table", question_id: "comparison" };
  for (const node of [bare, { ...bare, props: { columns: ["", ""] } }]) {
    const original = JSON.stringify(node);
    const other = savedDivider();
    const ui = open(node, table);
    const secondHeading = () => ui.field("content/column-headings").querySelectorAll("input")[1]!;
    secondHeading().value = "Goal";
    secondHeading().fire("input");
    ui.api.select(other);
    expect(node).toEqual({ ...bare, props: { columns: ["", "Goal"] } });
    expect(ui.api.changes().map(change => change.path)).toEqual(["props.columns"]);

    ui.api.select(node);
    expect(secondHeading().value).toBe("Goal");
    secondHeading().value = "";
    secondHeading().fire("input");
    expect(JSON.stringify(ui.api.collect(node).record)).toBe(original);
    ui.api.select(other);
    expect(JSON.stringify(node)).toBe(original);
    expect(ui.api.changes()).toEqual([]);
    expect(ui.api.collectOwners()).toEqual([]);
  }
});

it("edits a fifth column heading without moving or discarding cells, their spans or the heading-row flag", () => {
  const node = savedTable();
  const ui = open(node, table);
  const headings = ui.field("content/column-headings");
  const path = ALL_KEYS.find(key => key.id === "K6b-14")!.path;
  expect(spec.bindings[table + "/content/column-headings"]).toMatchObject({
    kind: "widget", widget: "list", owns: [path], config: { mode: "values", path },
  });
  const inputs = headings.querySelectorAll("input");
  expect(inputs.map(input => input.value)).toEqual(node.props.columns);
  const last = inputs.at(-1)!;
  last.value = "Target";
  last.fire("input");
  // Structural changes belong to the grid, where rows and headings can move together.
  for (const button of headings.querySelectorAll("button")) {
    if (button.textContent.startsWith("+ Add") || /^(Move|Remove) item /.test(button.getAttribute("aria-label") ?? "")) {
      button.click();
    }
  }
  const result = ui.api.collect(node);
  expect(result).toEqual({ changed: true, record: { ...node, props: { ...node.props,
    columns: ["Measure", "First", "Second", "Third", "Target"],
  } } });
  valid(result.record);
});

it.each(["Move item 2 down", "Remove item 2"])("preserves an earlier heading edit and raw cell rows after the stale action %s", action => {
  const node = { type: "Table", question_id: "comparison", props: { columns: ["Measure", "Now", "Goal"], heading_row: true } };
  const ui = open(node, table);
  const headings = ui.field("content/column-headings");
  const button = () => headings.querySelectorAll("button").find(item => item.getAttribute("aria-label") === action)!;
  const input = headings.querySelectorAll("input")[1]!;
  input.value = "Starting weight";
  input.fire("input");
  const columns = ["Measure", "Starting weight", "Goal"];
  const beforeRaw = { ...node, props: { ...node.props, columns } };
  const stale = button();
  expect(stale.disabled).toBe(false);
  const rows = [[
    { text: "Weight" }, { text: "82 kg" }, { text: "{{v:goal}} kg", spans: { goal: { var: "answer:goal_weight" } } },
  ]];
  const expected = { ...beforeRaw, props: { ...beforeRaw.props, rows } };
  applyRawProps(ui.field("content/advanced/raw-part-data"), beforeRaw, { rows });
  expect(ui.api.collect(node).record).toEqual(expected);
  stale.click();
  const result = ui.api.collect(node);
  expect(result).toEqual({ changed: true, record: expected });
  valid(result.record);
  ui.api.select(savedDivider());
  ui.api.select(node);
  expect(ui.api.collect(node).record).toEqual(expected);
  expect(headings.querySelectorAll("input").map(input => input.value)).toEqual(columns);
  expect(button().disabled).toBe(true);
});

it("renames one heading while keeping a sibling rename and a value column added through Raw part data", () => {
  const node = { type: "Table", question_id: "comparison", props: { columns: ["Measure", "Now"] } };
  const ui = open(node, table);
  const heading = ui.field("content/column-headings").querySelectorAll("input")[1]!;
  expect(heading.value).toBe("Now");
  const raw = { ...node, props: { columns: ["Metric", "Now", "Goal"], rows: [[
    { text: "Weight" }, { text: "82 kg" }, { text: "{{v:goal}} kg", spans: { goal: { var: "answer:goal_weight" } } },
  ]] } };
  applyRawProps(ui.field("content/advanced/raw-part-data"), node, raw.props);
  expect(ui.api.collect(node).record).toEqual(raw);
  heading.value = "Starting weight";
  heading.fire("input");
  const result = ui.api.collect(node);
  expect(result).toEqual({ changed: true, record: { ...raw, props: { ...raw.props, columns: ["Metric", "Starting weight", "Goal"] } } });
  valid(result.record);
});

it("keeps a stored medium Spacer size as Custom until picked and clears just its size or kind", () => {
  const node = savedDivider();
  const ui = open(node, divider);
  const height = ui.field("style/height");
  const kept = height.querySelector("[data-insp-custom-kept]")!;
  expect(kept.textContent).toBe("Custom (kept)");
  expect(kept.getAttribute("title")).toBe("m");
  expect(kept.disabled).toBe(true);
  const expected = { ...node, props: { ...node.props, size: "xl" } };
  expect(change(node, divider + "/style/height", "Extra large")).toEqual({
    changed: true, paths: ["props.size"], record: expected,
  });
  pick(height, "Extra large");
  expect(ui.api.collect(node).record).toEqual(expected);
  pick(height, "Medium");
  expect(ui.api.collect(node).record).toEqual({ ...node, props: { variant: "line", dyn: node.props.dyn } });
  // Slice P06: Empty space also clears the line-only settings (divider look, line draws in).
  const gap = change(node, divider + "/content/kind", "Empty space");
  const { line_draws: _lineDraws, ...motion } = (node.props.dyn as { motion: Record<string, unknown> }).motion;
  expect(gap).toEqual({ changed: true, paths: ["props.dyn.motion.line_draws", "props.variant"],
    record: { ...node, props: { size: "m", dyn: { ...node.props.dyn, motion } } } });
  valid(gap.record);
});

it("edits a legacy icon list's phone columns as a number and retains the original body lines", () => {
  const node = { type: "TextBlock", question_id: "old_list", props: {
    role: "body", text: "  Original line\n\nSecond line", dyn: { icon_list: { colour: "accent" } },
  } };
  const ui = open(node, icons);
  for (const count of [2, 1]) {
    const option = String(count);
    const expected = { ...node, props: { ...node.props, dyn: { icon_list: { colour: "accent", columns_phones: count } } } };
    expect(change(node, icons + "/style/columns-on-phones", option)).toEqual({
      changed: true, paths: ["props.dyn.icon_list.columns_phones"], record: expected,
    });
    pick(ui.field("style/columns-on-phones"), option);
    // X9 (conductor ruling, catalogue-defaults.ts ABSENT_IS_DEFAULT): 2 columns is what the visitor runtime draws when
    // the key is absent, so picking 2 on an absent key writes nothing; 1 writes its key.
    if (count === 2) expect(ui.api.collect(node)).toEqual({ changed: false, record: node });
    else expect(ui.api.collect(node)).toEqual({ changed: true, record: expected });
    valid(expected);
  }
  // Back to the default 2 in the same open gives the original record bytes.
  pick(ui.field("style/columns-on-phones"), "2");
  expect(JSON.stringify(ui.api.collect(node).record)).toBe(JSON.stringify(node));
});

it("changes the line draw direction and clears only that motion setting", () => {
  const node = savedDivider();
  const ui = open(node, divider);
  const draw = ui.field("animation/line-draws-in");
  expect(draw.hidden).toBe(false);
  pick(draw, "From the centre");
  expect(ui.api.collect(node).record.props.dyn.motion).toEqual({ ...node.props.dyn.motion, line_draws: "centre" });
  pick(draw, "No");
  const result = ui.api.collect(node);
  expect(result.record).toEqual({ ...node, props: { ...node.props, dyn: { motion: { start: "scroll", delay_s: 0.25 } } } });
  valid(result.record);
  pick(ui.field("content/kind"), "Empty space");
  expect(draw.hidden).toBe(true);
});

it("keeps item media and body lines when changing icon size and tick order", () => {
  const node = savedIcons();
  const ui = open(node, icons);
  pick(ui.field("style/icon-size"), "Small");
  pick(ui.field("animation/ticks"), "Shown");
  const { ticks, ...settings } = node.props.dyn.icon_list;
  expect(ticks).toBe("tick_one_one");
  const expected = { ...node, props: { ...node.props, dyn: { ...node.props.dyn, icon_list: { ...settings, icon_size: "small" } } } };
  expect(ui.api.collect(node).record).toEqual(expected);
  pick(ui.field("animation/ticks"), "Tick in one by one");
  const edited = ui.api.collect(node).record;
  expect(edited).toEqual({ ...node, props: { ...node.props, dyn: {
    ...node.props.dyn, icon_list: { ...node.props.dyn.icon_list, icon_size: "small" },
  } } });
  valid(edited);
});

it("offers every theme colour, clears only the override, and preserves icon-list items and text", () => {
  const node = savedIcons();
  const ui = open(node, icons);
  const select = ui.field("style/icon-colour").querySelector("select")!;
  expect(select.value).toBe(node.props.dyn.icon_list.colour);
  expect(select.querySelectorAll("option").map(option => option.value).sort())
    .toEqual([...FUNNEL_TOKEN_ROLES, "Theme: Success"].sort());
  for (const role of FUNNEL_TOKEN_ROLES) {
    select.value = role;
    select.fire("change");
    const edited = ui.api.collect(node).record;
    expect(edited).toEqual({ ...node, props: { ...node.props, dyn: {
      ...node.props.dyn, icon_list: { ...node.props.dyn.icon_list, colour: role },
    } } });
    valid(edited);
  }
  select.value = "Theme: Success";
  select.fire("change");
  const { colour, ...kept } = node.props.dyn.icon_list;
  expect(colour).toBe("brand_secondary");
  expect(ui.api.collect(node).record).toEqual({ ...node, props: { ...node.props, dyn: { ...node.props.dyn, icon_list: kept } } });
});

function classicGroup(key: string, node: Part) {
  const def = dynInspectorGroups().find(group => group.key === key)!;
  const document = miniDocument('<div data-dyn-group="' + key + '">' + def.html() + "</div>");
  const root = document.querySelector("[data-dyn-group]")!;
  type Group = { populate(record: Part, element: MiniNode): void; collect(scratch: unknown, element: MiniNode): void };
  const register = vi.fn<(name: string, group: Group) => void>();
  runInNewContext(def.script, { document, window: { __LG_STUDIO_DYN__: { group: register } } });
  const [name, group] = register.mock.calls[0]!;
  expect(name).toBe(key);
  group.populate(node, root);
  return { root, collect: (scratch: unknown = node) => group.collect(scratch, root) };
}

it("keeps line_draws when the classic motion collector runs through the shared How it appears timeline binding", () => {
  const node = savedDivider();
  valid(node);
  const original = JSON.stringify(node);
  const editor = classicGroup("motion", node);
  editor.root.querySelector("#lg-l5-motion-enter")!.value = "pop";
  const state = load(node, { live: true });
  touch(state, divider + "/animation/how-it-appears");
  const result = collect(state, spec.bindings, unexpected, (widget, scratch) => {
    expect(widget).toBe("timeline");
    editor.collect(scratch);
  });
  expect(result).toEqual({ changed: true, paths: ["props.dyn.motion"], record: { ...node,
    props: { ...node.props, dyn: { motion: { ...node.props.dyn.motion, enter: "pop" } } },
  } });
  expect(JSON.stringify(node)).toBe(original);
  valid(result.record);
});

it("collects the classic icon-list group byte-for-byte until its displayed colour actually changes", () => {
  const node = savedIcons();
  valid(node);
  const original = JSON.stringify(node);
  const editor = classicGroup("icon_list", node);
  const select = editor.root.querySelector("#lg-l3-icon-list-colour")!;
  const selected = select.querySelectorAll("option").find(option => option.value === select.value)!;
  expect(selected.value === "brand_secondary" || selected.textContent === "Custom (kept)").toBe(true);
  editor.collect();
  expect(JSON.stringify(node)).toBe(original);
  const { colour, ...kept } = node.props.dyn.icon_list;
  expect(colour).toBe("brand_secondary");
  const expected = { ...node, props: { ...node.props, dyn: { ...node.props.dyn, icon_list: kept } } };
  select.value = "success";
  editor.collect();
  expect(JSON.stringify(node)).toBe(JSON.stringify(expected));
  editor.collect();
  expect(JSON.stringify(node)).toBe(JSON.stringify(expected));
  valid(node);
});
