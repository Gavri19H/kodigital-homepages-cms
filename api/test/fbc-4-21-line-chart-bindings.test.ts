import { Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { spec, typeMap } from "../src/admin/leadgen/inspector/spec/parts-motion";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import type { Binding, CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { defaultVisualProps, validateVisualProps, type VisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const entry = "part-line-chart";
const prefix = entry + "/";
const axis = "content/labels-along-the-bottom/";
type Chart = { type: "Visual"; question_id: string; question_key: string; props: VisualProps };
interface Inspector {
  select(node: Chart): void;
  collect(node: Chart): { record: Chart; changed: boolean };
  changes(): { path: string }[];
}

function forecast(): Chart {
  const defaults = defaultVisualProps("line");
  return {
    type: "Visual", question_id: "forecast", question_key: "weight_forecast",
    props: {
      ...defaults, start: { var: "answer:weight", format: "whole" }, end: { num: 82 }, title: "Weight forecast",
      fill: { ...defaults.fill, seconds: 2.5, curve: "stops_starts_like_real" },
      axis_ticks: { start_label: "Now", goal_label: "Goal", week_word: "Week", every_month: false },
      line: {
        ...defaults.line!, shape: "steps", labels: "words", start_word: "Today", end_word: "Target",
        from_date: { var: "ready:today" }, to_date: { var: "calc:goal_date", format: "date_md_short" },
        callout: { point: "end", text: "Expected result" }, zone: { after: 1, label: "Maintain" },
      },
    },
  };
}

function sparse(): Chart {
  return { ...forecast(), props: { kind: "line", fill: defaultVisualProps("line").fill } };
}

function valid(node: Chart) {
  expect(validateVisualProps(node.props)).toEqual([]);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
}

let html: string;
let script: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  html = renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: [entry] });
  script = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
});

function open(node: Chart) {
  valid(node);
  expect(entryForNode(node)).toBe(entry);
  const before = JSON.stringify(node);
  const document = miniDocument(html);
  const client: Inspector = script.runInNewContext({ document, window: { addEventListener() {} } });
  client.select(node);
  const panel = document.querySelector('[data-insp-entry="part-line-chart"]')!;
  expect(panel.hidden).toBe(false);
  expect(JSON.stringify(node)).toBe(before);
  expect(client.changes()).toEqual([]);
  const untouched = client.collect(node);
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(before);
  const field = (suffix: string) => panel.querySelector(`[data-insp-control="${prefix + suffix}"]`)!;
  return { client, field, panel };
}

function unexpected(id: string): never { throw new Error("Unexpected binder read of " + id); }

function edit(node: Chart, suffix: string, value: unknown) {
  valid(node);
  const state = load(node, { live: true });
  const id = prefix + suffix;
  touch(state, id);
  return collect(state, spec.bindings, control => {
    expect(control).toBe(id);
    return value;
  }, unexpected);
}

function drawn(controls: readonly CatalogueControl[]): string[] {
  return controls.flatMap(c => c.items ? drawn(c.items) : c.t === "note" ? [] : [c.id]);
}

function claims(bindings: Readonly<Record<string, Binding>>) {
  return Object.entries(bindings).filter(([id]) => id.startsWith(prefix)).flatMap(([id, binding]) =>
    binding.kind === "widget" ? [id, ...binding.covers.filter(other => other !== id)] : [id]);
}

it("accounts for every drawn control, applicable standard binding and registered key on a line Visual", () => {
  const controls = drawn(CATALOGUE.find(item => item.id === entry)!.controls);
  const bound = claims(spec.bindings);
  const pending = spec.pending.filter(id => id.startsWith(prefix));
  expect([...bound, ...pending].sort()).toEqual(controls.sort());
  expect(typeMap["Visual:line"]).toBe(entry);
  for (const id of pending) expect(spec.pendingReasons?.[id]?.trim(), id).toBeTruthy();
  for (const id of bound) expect(PENDING_CONTROLS[id], id).toBeUndefined();
  for (const [id, binding] of Object.entries(std(entry))) {
    if (id === prefix + "style/more-placement/pull-up-over-the-part-above") {
      expect(spec.bindings[id], id).toMatchObject({ kind: "scalar", forTypes: ["Visual"], path: "props.dyn.pull_up" });
      const node = forecast();
      const pulled = { ...node, props: { ...node.props, dyn: { pull_up: { step: "sm" } } } };
      expect(validateSectionContent({ components: [pulled] }).errors).toEqual([]);
    } else if (binding.kind === "scalar" && binding.forTypes && !binding.forTypes.includes("Visual")) {
      expect(pending).toContain(id);
    } else expect(spec.bindings[id], id).toEqual(binding);
  }
  for (const [id, binding] of Object.entries(spec.bindings)) {
    if (!id.startsWith(prefix) || binding.kind !== "scalar" || binding.key.startsWith("existing:")) continue;
    const key = ALL_KEYS.find(key => key.id === binding.key);
    expect(key?.path, id).toBe(binding.path);
    expect([binding.owner, "part-type:Visual"], id).toContain(key?.record);
  }
  const { panel } = open(forecast());
  for (const id of controls) expect(panel.querySelector(`[data-insp-control="${id}"]`)?.hidden, id).toBe(false);
});

it("keeps each of the nine chart controls pending while its registered path is refused", () => {
  const props = forecast().props;
  const issues = validateVisualProps({
    ...props, note_under_chart: "Forecast", height: "tall", grid_lines: "dashed",
    line: { ...props.line, point_labels: "bubble", point_markers: "ring", middle_points: "grey",
      side_label: "Weight", callout_timing: "after_line", points_appear: "at_end" },
  });
  const dependencies = [
    { ids: ["K7a-06", "K7a-11", "K7a-12"], reason: "NEEDS: L7a-10 (validator)" },
    { ids: ["K7a-07", "K7a-08", "K7a-09", "K7a-10"], reason: "NEEDS: L7a-11 (validator) + L4-20 (classic readLine keeps new line keys)" },
    { ids: ["K7a-14", "K7a-15"], reason: "NEEDS: L7a-10 + L4-20" },
  ];
  for (const { ids, reason } of dependencies) for (const keyId of ids) {
    const key = ALL_KEYS.find(item => item.id === keyId)!;
    expect(key.record).toBe("part-type:Visual");
    const controls = key.backs.filter(id => id.startsWith(prefix));
    expect(controls).toHaveLength(1);
    const id = controls[0]!;
    if (issues.some(issue => issue.path === key.path)) expect(spec.pending).toContain(id);
    if (spec.pending.includes(id)) {
      expect(spec.bindings[id]).toBeUndefined();
      expect(spec.pendingReasons?.[id]).toBe(reason);
    } else expect(spec.bindings[id]).toMatchObject({ kind: "scalar", key: keyId, path: key.path, forTypes: ["Visual"] });
  }
});

it.each([["an authored", forecast], ["a sparse", sparse]] as const)("round-trips %s live chart without a single write", (_, make) => {
  const node = make();
  const before = JSON.stringify(node);
  const state = load(node, { live: true });
  open(node);
  const result = collect(state, spec.bindings, unexpected, unexpected);
  expect(result).toMatchObject({ changed: false, paths: [] });
  expect(JSON.stringify(result.record)).toBe(before);
  expect(JSON.stringify(node)).toBe(before);
});

const lineEdits = [
  ["content/points-on-the-line", "points", "12", 12],
  ["content/labels-on-the-points", "labels", "Every point", "every"],
  ["style/line-shape", "shape", "Straight", "straight"],
  ["style/fill-under-the-line", "area", true, true],
  ["style/colour-changes-from-start-to-end", "gradient", true, true],
] as const;

it.each(lineEdits)("edits only %s on an authored line", (suffix, prop, input, stored) => {
  const node = forecast();
  const result = edit(node, suffix, input);
  const expected = { ...node, props: { ...node.props, line: { ...node.props.line!, [prop]: stored } } };
  expect(result).toEqual({ changed: true, paths: ["props.line." + prop], record: expected });
  valid(result.record as Chart);
});

it("protects a chart without a line object while allowing its independent axis settings to be edited", () => {
  const node = sparse();
  const { client, field } = open(node);
  for (const [suffix] of lineEdits) expect(field(suffix).hidden, suffix).toBe(true);
  const caption = field(axis + "start-label").querySelector("input")!;
  caption.value = "Today";
  caption.fire("input");
  expect(client.changes().map(edit => edit.path)).toEqual(["props.axis_ticks.start_label"]);
  const { record } = client.collect(node);
  expect(record).toEqual({ ...node, props: { ...node.props, axis_ticks: { start_label: "Today" } } });
  valid(record);
});

it.each([["starts-at", "start"], ["ends-at", "end"]] as const)("edits %s with the real ValueRef picker", (suffix, prop) => {
  const node = forecast();
  const { client, field } = open(node);
  const picker = field("content/" + suffix).querySelector('[data-insp-widget-slot="value-ref"]')!;
  const number = picker.querySelector('input[type="number"]')!;
  number.value = "72.5";
  number.fire("input");
  expect(client.changes().map(change => change.path)).toEqual(["props." + prop]);
  const result = client.collect(node);
  expect(result).toEqual({ changed: true, record: { ...node, props: { ...node.props, [prop]: { num: 72.5 } } } });
  valid(result.record);
});

it.each([["start-label", "start_label"], ["goal-label", "goal_label"], ["week-word", "week_word"]] as const)(
  "clears %s without replacing the axis or the point words", (suffix, prop) => {
    const node = forecast();
    const result = edit(node, axis + suffix, "");
    const ticks = { ...node.props.axis_ticks };
    delete ticks[prop];
    const expected = { ...node, props: { ...node.props, axis_ticks: ticks } };
    expect(result).toEqual({ changed: true, paths: ["props.axis_ticks." + prop], record: expected });
    expect(result.record).not.toHaveProperty("props.axis_ticks." + prop);
    valid(result.record as Chart);
  },
);

it("keeps the accessible title and the part's duration independent", () => {
  const node = forecast();
  const duration = edit(node, "animation/takes", "1.5");
  expect(duration).toEqual({ changed: true, paths: ["props.fill.seconds"],
    record: { ...node, props: { ...node.props, fill: { ...node.props.fill, seconds: 1.5 } } } });
  const title = edit(node, "content/accessibility/described-for-screen-readers-as", "Your forecast");
  expect(title).toEqual({ changed: true, paths: ["props.title"],
    record: { ...node, props: { ...node.props, title: "Your forecast" } } });
  valid(duration.record as Chart);
  valid(title.record as Chart);
});

it("shows Custom (kept) for a valid unlisted curve and removes only the curve when Steady is selected", () => {
  const node = forecast();
  const { client, field } = open(node);
  const speed = field("animation/speed");
  const kept = speed.querySelector('[data-insp-custom-kept][aria-pressed="true"]')!;
  expect(kept.textContent).toBe("Custom (kept)");
  expect(kept.disabled).toBe(true);
  const slower = speed.querySelectorAll("[data-insp-option]").find(button => button.getAttribute("data-insp-option") === "Slows at the end")!;
  slower.click();
  expect(client.changes().map(change => change.path)).toEqual(["props.fill.curve"]);
  const { record } = client.collect(node);
  expect(record).toEqual({ ...node, props: { ...node.props, fill: { ...node.props.fill, curve: "slows_end" } } });
  valid(record);
  const reset = edit(record, "animation/speed", "Steady");
  const fill = { ...node.props.fill };
  delete fill.curve;
  const expected = { ...node, props: { ...node.props, fill } };
  expect(reset).toEqual({ changed: true, paths: ["props.fill.curve"], record: expected });
  expect(reset.record).not.toHaveProperty("props.fill.curve");
  expect(open(reset.record as Chart).field("animation/speed").querySelector('[aria-pressed="true"]')?.textContent).toBe("Steady");
});
