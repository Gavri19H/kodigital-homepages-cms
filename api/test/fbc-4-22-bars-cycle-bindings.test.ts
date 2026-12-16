import { Script } from "node:vm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { spec, typeMap } from "../src/admin/leadgen/inspector/spec/parts-motion";
import type { Binding, CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { defaultVisualProps, validateVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const entries = { bars: "part-bars-chart", cycle: "part-cycle" } as const;
type Kind = keyof typeof entries;

function savedChart(kind: Kind) {
  const props = defaultVisualProps(kind);
  if (props.bars) {
    props.bars.items = [{ label: "Energy", icon: "🌙", value: { num: 18 } }, { label: "Sleep", value: { var: "answer:sleep" } }];
    props.bars.sort = "biggest_first";
    props.fill.curve = "stops_starts_like_real"; // Accepted loader curve without a Bars speed chip.
  }
  if (props.cycle) {
    props.cycle.nodes[1]!.lit = { var: "answer:sleep", op: "gt", value: 2 };
    props.cycle.nodes[2]!.lit = { never: true };
  }
  const node = {
    type: "Visual", question_id: "saved_" + kind, question_key: "report_" + kind,
    layout: { width: { custom_px: 240 } }, props,
  };
  expect(validateVisualProps(props)).toEqual([]);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  return node;
}
type Chart = ReturnType<typeof savedChart>;

function unexpected(id: string): never { throw new Error("Unexpected collector " + id); }

function claims(bindings: Readonly<Record<string, Binding>>): Set<string> {
  return new Set(Object.entries(bindings).flatMap(([id, binding]) => binding.kind === "widget" ? [id, ...binding.covers] : [id]));
}

function drawnIds(controls: readonly CatalogueControl[]): string[] {
  return controls.flatMap(control => control.items ? drawnIds(control.items) : control.t === "note" ? [] : [control.id]);
}

function panel(kind: Kind, node: Chart) {
  const entry = entries[kind];
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: [entry] }));
  const window = {} as { __LG_INSPECTOR__: {
    select(record: Chart): void;
    collect(record: Chart): { changed: boolean; record: Chart };
    changes(): { path: string }[];
  } };
  new Script(inspectorClientScript()).runInNewContext({ window, document, selectedNode: () => node });
  const client = window.__LG_INSPECTOR__;
  client.select(node);
  const field = (suffix: string) => document.querySelector(`[data-insp-control="${entry}/${suffix}"]`)!;
  function pick(suffix: string, label: string) {
    const button = field(suffix).querySelectorAll("[data-insp-option]").find(option => option.getAttribute("data-insp-option") === label);
    expect(button, label).toBeDefined();
    button!.click();
  }
  return { client, field, pick };
}

describe.each(["bars", "cycle"] as const)("%s Visual inspector", kind => {
  const entry = entries[kind];

  it("accounts for every drawn control and checks scalar keys against their owner and path", () => {
    const drawing = CATALOGUE.find(item => item.id === entry)!;
    const ids = drawnIds(drawing.controls);
    expect(ids).toHaveLength(kind === "bars" ? 42 : 36);
    if (kind === "bars") expect(ids).toContain("part-bars-chart/style/gradient-inside-each-bar");
    const local = Object.fromEntries(Object.entries(spec.bindings).filter(([id]) => id.startsWith(entry + "/")));
    const bound = claims(local);
    const pending = spec.pending.filter(id => id.startsWith(entry + "/"));
    expect([...bound, ...pending].sort()).toEqual(ids.sort());
    expect(Object.keys(spec.pendingReasons!).filter(id => id.startsWith(entry + "/")).sort()).toEqual(pending.sort());
    for (const id of pending) expect(spec.pendingReasons![id], id).toMatch(/^NEEDS: /);
    const standard = claims(std(entry));
    for (const id of standard) {
      expect(bound.has(id), id).toBe(true);
      if (id.endsWith("/pull-up-over-the-part-above"))
        expect(local[id]).toMatchObject({ forTypes: ["Visual"], path: "props.dyn.pull_up" });
    }
    expect(typeMap["Visual:" + kind]).toBe(entry);
    expect(entryForNode(savedChart(kind))).toBe(entry);
    for (const [id, binding] of Object.entries(local)) {
      if (binding.kind !== "scalar" || binding.key.startsWith("existing:")) continue;
      const key = ALL_KEYS.find(key => key.id === binding.key);
      expect(key?.path, id).toBe(binding.path);
      expect(binding.owner).toBe("part");
      if (key?.record !== "part") expect([key?.record, binding.forTypes]).toEqual(["part-type:Visual", ["Visual"]]);
      if (!standard.has(id)) expect(binding.seed).toBe(key?.drawnStart === undefined ? undefined : "drawn");
    }
  });

  it("populates a live node without writing and keeps its unmatched choice through a different edit", () => {
    const node = savedChart(kind);
    const bytes = JSON.stringify(node);
    const state = load(node, { live: true });
    const ui = panel(kind, node);
    expect(JSON.stringify(node)).toBe(bytes);
    if (kind === "bars") {
      const kept = ui.field("animation/speed").querySelector("[data-insp-custom-kept]")!;
      expect(kept.textContent).toBe("Custom (kept)");
      expect(kept.disabled).toBe(true);
      expect(kept.getAttribute("title")).toBe("stops_starts_like_real");
    } else {
      const rowWidth = ui.field("style/more-placement/width-in-its-row");
      expect(rowWidth.querySelector("[data-insp-custom-kept]")).toBeNull();
      expect(rowWidth.querySelectorAll("[data-exact-custom]")).toHaveLength(1);
      expect(rowWidth.querySelector("[data-exact-custom]")?.getAttribute("aria-pressed")).toBe("true");
      expect(rowWidth.querySelector('[data-inline-key="width"]')?.value).toBe("240");
    }
    expect(ui.client.changes()).toEqual([]);
    for (const result of [ui.client.collect(node), collect(state, spec.bindings, unexpected, unexpected)]) {
      expect(result.changed).toBe(false);
      expect(JSON.stringify(result.record)).toBe(bytes);
    }

    const expected = structuredClone(node);
    if (kind === "bars") {
      ui.pick("style/value-position", "Above the bar");
      expected.props.bars!.value_position = "above_bar";
    } else {
      ui.pick("animation/repeat", "A glow keeps travelling round the loop");
      expected.props.cycle!.repeat = "glow_keeps_travelling_round";
    }
    const path = kind === "bars" ? "props.bars.value_position" : "props.cycle.repeat";
    expect(ui.client.changes().map(edit => edit.path)).toEqual([path]);
    const result = ui.client.collect(node);
    expect(result).toEqual({ changed: true, record: expected });
    expect(validateSectionContent({ components: [result.record] }).errors).toEqual([]);
    expect(JSON.stringify(node)).toBe(bytes);
  });

  it("deletes only the optional field when its absent option is picked", () => {
    const node = savedChart(kind);
    const expected = structuredClone(node);
    if (kind === "bars") node.props.bars!.icon = "circle";
    else node.props.cycle!.line_style = "solid";
    const ui = panel(kind, node);
    if (kind === "bars") ui.pick("style/icon", "None");
    else ui.pick("style/lines", "Dashed");
    expect(ui.client.changes().map(edit => edit.path)).toEqual([kind === "bars" ? "props.bars.icon" : "props.cycle.line_style"]);
    const result = ui.client.collect(node);
    expect(result.changed).toBe(true);
    expect(JSON.stringify(result.record)).toBe(JSON.stringify(expected));
    expect(validateSectionContent({ components: [result.record] }).errors).toEqual([]);
  });

  it("leaves an old Visual without a stored kind-specific settings object untouched", () => {
    const node = savedChart(kind);
    delete node.props[kind];
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    const bytes = JSON.stringify(node);
    const ui = panel(kind, node);
    expect(ui.client.changes()).toEqual([]);
    const result = ui.client.collect(node);
    expect(result.changed).toBe(false);
    expect(JSON.stringify(result.record)).toBe(bytes);
    expect(JSON.stringify(node)).toBe(bytes);
  });
});

it("edits the stored Visual fields and keeps every bar value and lighting rule", () => {
  const cases = [
    ["bars", "content/show-as-shares-of-100", true, "bars", "shares", true],
    ["bars", "content/value-shown", "%", "fill", "show", "percent"],
    ["bars", "content/number-in-the-headline-follows-the-bars-shown", true, "bars", "number_headline_follows", true],
    ["bars", "style/direction", "Bar behind label", "bars", "direction", "behind_label"],
    ["bars", "style/icon", "In a circle", "bars", "icon", "circle"],
    ["bars", "style/tick-when-a-bar-is-full", true, "bars", "tick", true],
    ["bars", "animation/speed", "Slows at the end", "fill", "curve", "slows_end"],
    ["cycle", "content/word-in-the-middle", "You", "cycle", "word_middle", "You"],
    ["cycle", "style/shape", "Two lines", "cycle", "shape", "two_lines"],
    ["cycle", "style/arrows", "None", "cycle", "arrows", false],
    ["cycle", "style/words-sit-in", "Plain text", "cycle", "words_sit", "plain_text"],
    ["cycle", "style/size", "Large", "cycle", "size", "large"],
    ["cycle", "animation/gap-between-words", 0.35, "cycle", "gap_between_words", 0.35],
    ["cycle", "animation/lines", "Draw between the words", "cycle", "lines_appear", "draw_between"],
    ["cycle", "animation/lit-words", "Light up last, one by one", "cycle", "lit_words", "last_one_by_one"],
  ] as const;
  for (const [kind, suffix, input, group, field, stored] of cases) {
    const node = savedChart(kind);
    const id = entries[kind] + "/" + suffix;
    const state = load(node, { live: true });
    touch(state, id);
    const result = collect(state, spec.bindings, () => input, unexpected);
    const expected = { ...node, props: { ...node.props, [group]: { ...node.props[group], [field]: stored } } };
    expect(result, id).toEqual({ changed: true, paths: ["props." + group + "." + field], record: expected });
    expect(validateSectionContent({ components: [result.record] }).errors, id).toEqual([]);
  }
});

it("uses the count-up object's presence, preserving authored options when already on", () => {
  const suffix = "animation/numbers-count-up-with-the-bars";
  const node = savedChart("bars");
  const enabled = panel("bars", node);
  const first = enabled.field(suffix).querySelector("[data-insp-input]")!;
  expect(first.checked).toBe(false);
  first.checked = true;
  first.fire("change");
  expect(enabled.client.changes().map(edit => edit.path)).toEqual(["props.dyn.count_up"]);
  const result = enabled.client.collect(node);
  expect(result.record).toEqual({ ...node, props: { ...node.props, dyn: { count_up: {} } } });
  expect(validateSectionContent({ components: [result.record] }).errors).toEqual([]);

  const saved = { ...node, props: { ...node.props, dyn: { count_up: { from: 5, seconds: 2 }, motion: { enter: "fade" } } } };
  expect(validateSectionContent({ components: [saved] }).errors).toEqual([]);
  const ui = panel("bars", saved);
  const toggle = ui.field(suffix).querySelector("[data-insp-input]")!;
  expect(toggle.checked).toBe(true);
  toggle.fire("change");
  expect(ui.client.collect(saved)).toEqual({ changed: false, record: saved });
  toggle.checked = false;
  toggle.fire("change");
  expect(ui.client.collect(saved)).toEqual({ changed: true, record: { ...saved, props: { ...saved.props, dyn: { motion: { enter: "fade" } } } } });
});
