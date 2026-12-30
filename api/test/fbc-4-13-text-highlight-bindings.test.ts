import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups, dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-content";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { flattenComponents, validateSectionContent, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());
ensureDynamicRegistered();

type Part = { type: string; question_id: string; props: Record<string, unknown> };
type Group = { populate(node: Part, root: MiniNode): void; collect(node: Part, root: MiniNode): void };

function studioGroup(name: string) {
  const definition = dynInspectorGroups().find(group => group.key === name)!;
  const document = miniDocument(definition.html());
  const register = vi.fn<(key: string, group: Group) => void>();
  runInNewContext(definition.script, { window: { __LG_STUDIO_DYN__: { group: register } }, document });
  const [key, group] = register.mock.calls[0]!;
  expect(key).toBe(name);
  return { group, root: document.root };
}

function textWith(dyn: Record<string, unknown>): Part {
  return { type: "TextBlock", question_id: "text", props: { role: "body", text: "See our policy", dyn } };
}

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const fixture = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
const rows: { content_json: string }[] = JSON.parse(readFileSync(existsSync(liveCopy) ? liveCopy : fixture, "utf8"));
const copied = rows.flatMap(row => flattenComponents((JSON.parse(row.content_json) as LeadgenSectionContent).components))
  .find(node => node.type === "TextBlock" && node.props?.role === "heading")!;
const statTile = dynLibraryTiles().find(tile => tile.defaultType === "BigNumber")!;

function bigNumber(): Part {
  return {
    type: statTile.defaultType, question_id: "stat", props: {
      ...structuredClone(statTile.defaultProps), number_mode: "range", number_to: { var: "answer:goal", format: "whole" },
      before: "$", label: "Weekly", tiles_under_number: [{ label: "Goal", value: "70", icon: "★" }],
    },
  };
}

function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => control.items ? leaves(control.items) : control.t === "note" ? [] : [control]);
}

function unexpected(id: string): never {
  throw new Error("Unexpected read of " + id);
}

function pick(field: MiniNode, label: string) {
  const button = field.querySelectorAll("[data-insp-option]").find(item => item.getAttribute("data-insp-option") === label);
  expect(button, label).toBeDefined();
  button!.click();
}

interface Inspector {
  select(node: Part): void;
  collect(node: Part): { changed: boolean; record: Part };
  collectOwners(): unknown[];
  changes(): { path: string }[];
  seedNewPart(type: string): Record<string, unknown>;
}

function open(entry: string, node: Part) {
  const html = renderInspectorV2({ live: true, sectionPublicId: null, quoteId: null }, { entries: [entry] });
  const document = miniDocument(`<html><head></head><body><aside id="lg-studio-inspector" hidden></aside>${html}</body></html>`);
  // The existing values group places its picker and preview immediately after the Text input.
  function insertAdjacentElement(this: MiniNode, position: string, sibling: MiniNode) {
    expect(position).toBe("afterend");
    const parent = this.parentNode!;
    parent.childNodes.splice(parent.childNodes.indexOf(this) + 1, 0, sibling);
    sibling.parentNode = parent;
  }
  for (const input of document.querySelectorAll("input, textarea")) Object.assign(input, { insertAdjacentElement });
  const create = document.createElement;
  document.createElement = tag => Object.assign(create(tag), { insertAdjacentElement });
  const implementations: Record<string, Group> = {};
  const window = { addEventListener() {}, __LG_STUDIO_DYN__: {
    _groups: implementations, group: (key: string, group: Group) => { implementations[key] = group; },
  } };
  const scope = { document, window, selectedNode: () => node, Event, URL, MutationObserver: class { observe() {} } };
  for (const key of ["count_up", "clamp", "highlight", "linked_words", "vars"]) {
    const definition = dynInspectorGroups().find(group => group.key === key)!;
    runInNewContext("(function () {" + definition.script + "}());", scope);
  }
  const client: Inspector = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", scope);
  Object.assign(client, { studio: { selected: () => node, state: () => ({}), on() {} } });
  client.select(node);
  runInNewContext(document.querySelector("script[data-insp-display]")!.textContent, scope);
  const panel = document.querySelector(`[data-insp-entry="${entry}"]`)!;
  expect(panel.hidden).toBe(false);
  expect(panel.querySelector("[data-insp-group-error]")?.textContent).toBeUndefined();
  const field = (name: string) => panel.querySelector(`[data-insp-control="${entry}/${name}"]`)!;
  return { client, field };
}

const entries = [
  { entry: "part-text", count: 48, make: () => structuredClone(copied) as Part },
  { entry: "part-highlight", count: 47, make: bigNumber },
] as const;

describe.each(entries)("$entry", ({ entry, count, make }) => {
  it("accounts for every real catalogue leaf once and matches each new scalar to its KeyDef", () => {
    const drawn = leaves(CATALOGUE.find(item => item.id === entry)!.controls).map(control => control.id);
    expect(drawn).toHaveLength(count);
    const claimed: string[] = [];
    for (const [id, binding] of Object.entries(spec.bindings)) {
      if (!id.startsWith(entry + "/")) continue;
      claimed.push(id);
      if (binding.kind === "widget") claimed.push(...binding.covers.filter(covered => covered !== id));
      if (binding.kind !== "scalar" || binding.key.startsWith("existing:")) continue;
      const key = ALL_KEYS.find(def => def.id === binding.key)!;
      expect(binding.path, id).toBe(key.path);
      expect(binding.owner).toBe("part");
      if (key.record !== "part") {
        const type = entry === "part-text" ? "TextBlock" : "BigNumber";
        expect(key.record, id).toBe("part-type:" + type);
        expect(binding.forTypes, id).toEqual([type]);
        expect(binding.seed, id).toBe(key.drawnStart === undefined ? undefined : "drawn");
      }
    }
    const pending = spec.pending.filter(id => id.startsWith(entry + "/"));
    expect([...claimed, ...pending].sort()).toEqual(drawn.sort());
    expect(Object.keys(PENDING_CONTROLS).filter(id => id.startsWith(entry + "/")).sort()).toEqual([...pending].sort());
    for (const id of pending) expect(spec.pendingReasons?.[id], id).toBeTruthy();
    for (const [id, shared] of Object.entries(std(entry))) expect(spec.bindings[id], id).toEqual(shared);
  });

  it("populates a validated part and collects byte-identical JSON without a touch", () => {
    const node = make();
    const original = JSON.stringify(node);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(entryForNode(node)).toBe(entry);
    const { client } = open(entry, node);
    expect(JSON.stringify(node)).toBe(original);
    expect(client.changes()).toEqual([]);
    expect(client.collectOwners()).toEqual([]);
    const saved = client.collect(node);
    expect(saved.changed).toBe(false);
    expect(JSON.stringify(saved.record)).toBe(original);
    const unchanged = collect(load(node, { live: true }), spec.bindings, unexpected, unexpected);
    expect(unchanged.changed).toBe(false);
    expect(unchanged.paths).toEqual([]);
    expect(JSON.stringify(unchanged.record)).toBe(original);
  });

  it("edits the count-up controls through the existing group and preserves its other timing fields", () => {
    const node = make();
    node.props.dyn = { count_up: { seconds: 0.7, in_turn: false, from: 5 } };
    const { client, field } = open(entry, node);
    const from = field("animation/count-up-from").querySelector("input")!;
    expect(from.value).toBe("5");
    from.value = "9";
    from.fire("input");
    expect(client.collect(node).record.props.dyn).toEqual({ count_up: { seconds: 0.7, in_turn: false, from: 9 } });
    pick(field("animation/several-numbers"), "Count one after another");
    const edited = client.collect(node);
    expect(edited.record.props).toEqual({ ...node.props, dyn: { count_up: { seconds: 0.7, in_turn: true, from: 9 } } });
    expect(validateSectionContent({ components: [edited.record] }).errors).toEqual([]);
    const on = field("animation/count-up-when-shown").querySelector('[type="checkbox"]')!;
    on.checked = false;
    on.fire("change");
    // C-31 item 4 (X1): turning count-up off removes the group and the props.dyn it leaves empty (never saved as {}).
    const { dyn: _dyn, ...rest } = node.props;
    expect(client.collect(node).record.props).toEqual(rest);
    expect(from.disabled).toBe(true);
  });
});

it("Kind moves exact Text sizes to the new role without leaving a size behind", () => {
  const sizes = { "text.size": 17, "text.size@desktop": 23 };
  const node = { ...textWith({}), look: { body_text: { ...sizes, "text.weight": 500 } } };
  const { client, field } = open("part-text", node);
  pick(field("content/role"), "Kicker");
  const changed = client.collect(node).record;
  expect(changed.props.role).toBe("category_label");
  expect(changed).toEqual({ ...node, props: { ...node.props, role: "category_label" },
    look: { body_text: { "text.weight": 500 }, chip: sizes } });
  expect(node.look.body_text["text.size"]).toBe(17);
});

it("maps all seven roles on the copied TextBlock and changes exactly props.role", () => {
  const node = structuredClone(copied) as Part;
  const original = JSON.stringify(node);
  const id = "part-text/content/role";
  const { client, field } = open("part-text", node);
  for (const [label, role] of Object.entries({
    Body: "body", Kicker: "category_label", Helper: "helper", Legal: "legal", Reassurance: "reassurance", "Secure badge": "secure_badge",
    Heading: "heading",
  })) {
    const state = load(node, { live: true });
    touch(state, id);
    const result = collect(state, spec.bindings, control => control === id ? label : unexpected(control), unexpected);
    const expected = { ...node, props: { ...node.props, role } };
    expect(result.record).toEqual(expected);
    expect(result.paths).toEqual(node.props.role === role ? [] : ["props.role"]);
    pick(field("content/role"), label);
    expect(client.collect(node).record).toEqual(expected);
    expect(validateSectionContent({ components: [result.record] }).errors).toEqual([]);
  }
  expect(JSON.stringify(node)).toBe(original);
});

it("shows an unmatched stored colour as Custom (kept) and removes only its path on the absent option", () => {
  const node = { ...structuredClone(copied), design_overrides: { corners: "rounded", featureColor: "#345678" } } as Part;
  const original = JSON.stringify(node);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const { client, field } = open("part-text", node);
  const picker = field("style/text-colour").querySelector("select")!;
  expect(picker.querySelector("[data-insp-custom-kept]")?.textContent).toBe("Custom (kept)");
  expect(picker.value).toBe("#345678");
  expect(JSON.stringify(client.collect(node).record)).toBe(original);
  const absent = picker.querySelector("option[data-insp-absent]")!;
  expect(absent.value).toBe("Role colour (theme)");
  picker.value = absent.value;
  picker.fire("change");
  expect(client.collect(node)).toEqual({ changed: true, record: { ...node, design_overrides: { corners: "rounded" } } });
  expect(client.changes().map(change => change.path)).toEqual(["design_overrides.featureColor"]);
});

it("edits a linked phrase and the catalogue's More / Less fields through their registered groups", () => {
  const node = textWith({
    linked_words: { links: [{ url: "/old", words: "policy" }] },
    clamp: { less: "Collapse", unit: "lines", max: 3 },
  });
  const { client, field } = open("part-text", node);
  const url = field("content/linked-words/links").querySelector('[data-l2="link-url"]')!;
  expect(url.value).toBe("/old");
  url.value = "/terms";
  url.fire("input");
  const more = field("content/shorten-long-text/more-label").querySelector("input")!;
  more.value = "Expand";
  more.fire("input");
  const dyn = { linked_words: { links: [{ words: "policy", url: "/terms" }] }, clamp: { less: "Collapse", unit: "lines", max: 3, more: "Expand" } };
  expect(client.collect(node).record.props.dyn).toEqual(dyn);
  pick(field("content/shorten-long-text/count-by"), "Characters");
  const max = field("content/shorten-long-text/shorten-after").querySelector("input")!;
  max.value = "120";
  max.fire("input");
  const edited = client.collect(node);
  expect(edited.record.props.dyn).toEqual({ ...dyn, clamp: { ...dyn.clamp, unit: "characters", max: 120 } });
  expect(validateSectionContent({ components: [edited.record] }).errors).toEqual([]);
});

it("populates the existing answer token and its format in the registered values widget", () => {
  const node = textWith({ vars: { spans: { age: { var: "answer:age", format: "whole" } } } });
  node.props.text = "Age: {{v:age}}";
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const { client, field } = open("part-text", node);
  const text = field("content/text");
  expect(text.querySelector("[data-dyn-var-target]")?.getAttribute("data-dyn-var-target")).toBe(text.querySelector("textarea")!.id);
  const row = field("content/values-from-answers/values-used").querySelector('[data-l1-span="age"]')!;
  expect(row.querySelector("select")!.value).toBe("whole");
  expect(client.collect(node)).toEqual({ changed: false, record: node });
});

it("highlights text selected in the catalogue textarea and presents the stored phrase in its table", () => {
  const node = textWith({ highlight: { struck: [], words: ["our"] } });
  const { client, field } = open("part-text", node);
  const table = field("content/highlight-words/highlighted");
  expect(table.querySelector("tbody td")?.textContent).toContain("our");
  const group = field("content/highlight-words/btns-1");
  const hidden = group.querySelector("[data-l3-highlight-words]")!;
  Object.assign(hidden, { dispatchEvent(event: Event) { hidden.fire(event.type); } });
  Object.assign(field("content/text").querySelector("textarea")!, { selectionStart: 8, selectionEnd: 14 });
  group.querySelector("[data-l3-highlight-add]")!.click();
  expect(table.querySelector("tbody")!.children).toHaveLength(2);
  const edited = client.collect(node);
  expect(edited.record.props.dyn).toEqual({ highlight: { struck: [], words: ["our", "policy"] } });
  expect(validateSectionContent({ components: [edited.record] }).errors).toEqual([]);
});

it("writes BigNumber fields one path at a time and seeds only the authored starts on a new part", () => {
  const node = bigNumber();
  const { client, field } = open("part-highlight", node);
  const label = field("content/label").querySelector("input")!;
  label.value = "Monthly";
  label.fire("change");
  expect(client.collect(node)).toEqual({ changed: true, record: { ...node, props: { ...node.props, label: "Monthly" } } });
  expect(client.changes().map(change => change.path)).toEqual(["props.label"]);
  pick(field("style/tiles-per-row"), "1 (stacked rows)");
  pick(field("style/inside-a-tile"), "Label above, value with icon");
  pick(field("style/look"), "Tiles row");
  const edited = client.collect(node);
  expect(edited.record.props).toEqual({ ...node.props, label: "Monthly", tiles_per_row: 1, inside_tile: "label_above_value_icon", look: "tiles_row" });
  expect(validateSectionContent({ components: [edited.record] }).errors).toEqual([]);
  expect(client.seedNewPart("BigNumber")).toMatchObject({ look: "number_and_tiles", inside_tile: "value_over_label", tiles_per_row: 3 });
});

it("keeps a custom BigNumber width and clears only that path when the operator picks Auto", () => {
  const node = { ...bigNumber(), layout: { width: { custom_px: 360 }, align: "end" } };
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const { client, field } = open("part-highlight", node);
  const width = field("style/more-placement/width-in-its-row");
  expect(width.querySelector("[data-insp-custom-kept]")?.textContent).toBe("Custom (kept)");
  expect(JSON.stringify(client.collect(node).record)).toBe(JSON.stringify(node));
  const state = load(node, { live: true });
  touch(state, "part-highlight/style/more-placement/width-in-its-row");
  const expected = { ...node, layout: { align: "end" } };
  expect(collect(state, spec.bindings, () => "Auto", unexpected)).toEqual({ changed: true, record: expected, paths: ["layout.width"] });
  pick(width, "Auto");
  expect(client.collect(node)).toEqual({ changed: true, record: expected });
});

it("keeps unsupported choices pending when saving their stored shapes would fail", () => {
  const text = textWith({});
  const stat = bigNumber();
  const checks: [Part, string, string, string, string, string][] = [
    [text, "K6a-05", "text_look", "background", "soft_box_theme_colour", "part-text/style/background"],
    [text, "K6a-06", "text_look", "box_shape", "pill", "part-text/style/box-shape"],
    [text, "K6a-07", "text_motion", "words_appear", "typed_out", "part-text/animation/words-appear"],
    [stat, "K6a-08", "count_up", "speed", "slows_end", "part-highlight/animation/speed"],
  ];
  for (const [node, key, group, field, value, id] of checks) {
    const backs = key === "K6a-08" ? [id, "part-text/animation/speed"]
      : key === "K6a-05" || key === "K6a-06" ? [id, id.replace("part-text/", "part-trust/")] : [id];
    expect(ALL_KEYS.find(def => def.id === key)).toMatchObject({ record: "part", path: `props.dyn.${group}.${field}`, backs });
    const candidate = { ...node, props: { ...node.props, dyn: { [group]: { [field]: value } } } };
    const problems = validateSectionContent({ components: [candidate] }).errors;
    if (id === "part-text/style/box-shape") {
      expect(problems.some(problem => problem.path.startsWith(`components[0].props.dyn.${group}`))).toBe(true);
      expect(spec.pending).not.toContain(id);
    } else if (problems.some(problem => problem.path.startsWith(`components[0].props.dyn.${group}`))) {
      expect(spec.pending, id).toContain(id);
    }
  }
  for (const [id, path] of Object.entries({
    "K6b-02": "props.number_mode", "K6b-03": "props.tiles_under_number", "K6b-06": "props.number", "K6b-30": "props.number_to",
  })) expect(ALL_KEYS.find(def => def.id === id)).toMatchObject({ record: "part-type:BigNumber", path });
  expect(ALL_KEYS.some(def => def.id === "K6b-05")).toBe(false);
  const modeOnly = { ...stat, props: { ...stat.props, number_mode: "one" } };
  const invalid = validateSectionContent({ components: [modeOnly] }).errors;
  if (invalid.some(problem => problem.path.endsWith("number_to"))) {
    // A future compound editor may own both paths. A mode-only scalar cannot save this choice.
    expect(spec.bindings["part-highlight/content/number"]?.kind).not.toBe("scalar");
  }
});

describe("classic Studio collectors", () => {
  it("preserves edits made to the stored groups after a classic tab was populated", () => {
    const count = studioGroup("count_up");
    const icons = studioGroup("icon_list");
    const node = textWith({ count_up: { from: 5 } });
    count.group.populate(node, count.root);
    icons.group.populate(node, icons.root);
    const iconList = { colour: "success", columns_phones: 2, items: [{ title: "First" }] };
    node.props.dyn = { count_up: { from: 8, speed: "slows_end" }, icon_list: iconList };
    count.root.querySelector("#lg-count-up-seconds")!.value = "2";
    count.group.collect(node, count.root);
    icons.group.collect(node, icons.root);
    expect(node.props.dyn).toEqual({ count_up: { from: 8, speed: "slows_end", seconds: 2 }, icon_list: iconList });
    icons.group.populate(node, icons.root);
    const original = JSON.stringify(node);
    icons.group.collect(node, icons.root);
    expect(JSON.stringify(node)).toBe(original);
  });

  it("keeps count-up speed and explicit defaults when collecting the outgoing part or editing one field", () => {
    const { group, root } = studioGroup("count_up");
    const node = textWith({ count_up: { from: 5, speed: "slows_end" } });
    const original = JSON.stringify(node);
    group.populate(node, root);
    group.collect(node, root);
    expect(JSON.stringify(node)).toBe(original);
    root.querySelector("#lg-count-up-from")!.value = "7";
    group.collect(node, root);
    expect(node.props.dyn).toEqual({ count_up: { from: 7, speed: "slows_end" } });

    const saved = { speed: "slows_end", in_turn: false, seconds: 1.5, from: 0 };
    node.props.dyn = { count_up: saved, highlight: { words: ["policy"] } };
    group.populate(node, root);
    root.querySelector("#lg-count-up-seconds")!.value = "2";
    group.collect(node, root);
    expect(JSON.stringify(node.props.dyn)).toBe(JSON.stringify({
      count_up: { ...saved, seconds: 2 }, highlight: { words: ["policy"] },
    }));
    root.querySelector('[type="checkbox"]')!.checked = false;
    group.collect(node, root);
    expect(node.props.dyn).toEqual({ highlight: { words: ["policy"] } });
  });

  it("keeps all four icon-list rows, their order and tick settings across colour edits and removes the group on disable", () => {
    const { group, root } = studioGroup("icon_list");
    const items = [
      { title: "First" }, { title: "Second", icon: { kind: "emoji", emoji: "✓" } },
      { title: "Third", line: "Three" }, { title: "Fourth" },
    ];
    const saved = { colour: "accent", items, ticks: "tick_one_one", columns_phones: 2 };
    const node = textWith({ icon_list: saved, count_up: {} });
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    const original = JSON.stringify(node);
    group.populate(node, root);
    group.collect(node, root);
    expect(JSON.stringify(node)).toBe(original);
    root.querySelector("#lg-l3-icon-list-colour")!.value = "success";
    group.collect(node, root);
    expect(JSON.stringify(node.props.dyn)).toBe(JSON.stringify({
      icon_list: { items, ticks: "tick_one_one", columns_phones: 2 }, count_up: {},
    }));
    root.querySelector("[data-l3-icon-list-on]")!.checked = false;
    group.collect(node, root);
    expect(node.props.dyn).toEqual({ count_up: {} });
  });
});

it("R7 K2 · Text edits Walk 06's exact size, weight and count-up speed, then reopens without a write", () => {
  const rows = JSON.parse(readFileSync(new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url), "utf8"));
  const node: Part = JSON.parse(rows.find((row: { id: number }) => row.id === 95).content_json).components[1];
  const ui = open("part-text", node);
  expect(ui.client.collect(node).changed).toBe(false);
  const size = ui.field("style/exact-size").querySelector("input")!;
  expect(size.value).toBe("");
  size.value = "60";
  size.fire("input");
  pick(ui.field("style/weight"), "Extra bold");
  pick(ui.field("animation/speed"), "Steady");
  const edited = ui.client.collect(node).record;
  expect(edited.props.dyn).toEqual({
    count_up: { seconds: 2, in_turn: true, speed: "steady" },
    text_look: { size_px: 60, weight: "extra_bold" },
  });
  const again = open("part-text", edited);
  expect(again.client.collect(edited).changed).toBe(false);
  expect(again.field("style/exact-size").querySelector("input")!.value).toBe("60");
  expect(again.field("animation/speed").querySelector('[aria-pressed="true"]')?.textContent).toBe("Steady");
  const toggle = again.field("animation/count-up-when-shown").querySelector('[type="checkbox"]')!;
  toggle.checked = false;
  toggle.fire("change");
  expect(again.client.collect(edited).record.props.dyn).not.toHaveProperty("count_up");
  expect(again.field("animation/speed").querySelector("button")!.disabled).toBe(true);
});

it("R7 K2 · Highlight reopens the exact prefix and suffix typed around the number on WF48", () => {
  const node: Part = { type: "BigNumber", question_id: "stat", props: { number: { num: 36 }, look: "plain" } };
  const ui = open("part-highlight", node);
  for (const [field, value] of [["before", "Over "], ["after", " million"]] as const) {
    const input = ui.field("content/" + field + "-the-number").querySelector("input")!;
    input.value = value;
    input.fire("input");
  }
  const saved = ui.client.collect(node).record;
  expect(saved.props).toEqual({ ...node.props, before: "Over ", after: " million" });
  const again = open("part-highlight", saved);
  expect(again.field("content/after-the-number").querySelector("input")!.value).toBe(" million");
  expect(again.client.collect(saved)).toEqual({ changed: false, record: saved });
});
