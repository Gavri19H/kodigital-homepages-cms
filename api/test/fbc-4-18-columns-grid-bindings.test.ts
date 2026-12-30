import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-layout";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import type { Binding, CatalogueControl } from "../src/admin/leadgen/inspector/types";
import {
  LEADGEN_GAP_TOKENS, LEADGEN_STACK_ALIGNS, validateSectionContent, type LeadgenComponentNode,
} from "../src/public/leadgen/components/content-schema";
import { renderGridContainer } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

type Container = "Columns" | "GridContainer";
const entries = { Columns: "part-columns", GridContainer: "part-grid" } as const;
const types = ["Columns", "GridContainer"] as const;
const savedLimit = { min: 1, max: 5, reveal: "one_by_one", gap_s: 0.7 };

function part(type: Container, props: Record<string, unknown> = {}): LeadgenComponentNode {
  return {
    type, question_id: "plan", question_key: "plan_summary",
    layout: { width: { custom_px: 360 } },
    design_overrides: { columns: 4, gridGap: "16px" },
    props: { dyn: { limit: savedLimit }, ...props },
    children: [
      { type: "TextBlock", question_id: "heading", props: { role: "body", text: "Plan" } },
      { type: "TextBlock", question_id: "detail", props: { role: "body", text: "Details" } },
    ],
  };
}

function valid(node: unknown) {
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
}

function drawn(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => {
    if (control.t === "group") return drawn(control.items ?? []);
    return control.t === "note" ? [] : [control];
  });
}

function claimed(bindings: Readonly<Record<string, Binding>>) {
  return new Set(Object.entries(bindings).flatMap(([id, b]) => b.kind === "widget" ? [id, ...b.covers] : [id]));
}

type Inspector = {
  select(node: LeadgenComponentNode): void;
  collect(node: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
  changes(): { path: string }[];
  seedNewPart(type: Container): Record<string, unknown>;
};

function open(node: LeadgenComponentNode) {
  valid(node);
  const entry = entryForNode(node)!;
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: [entry] }));
  const client: Inspector = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: { addEventListener() {} }, Event });
  const original = JSON.stringify(node);
  client.select(node);
  expect(JSON.stringify(node)).toBe(original);
  expect(client.changes()).toEqual([]);
  const untouched = client.collect(node);
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(original);
  const panel = document.querySelector(`[data-insp-entry="${entry}"]`)!;
  expect(panel.hidden).toBe(false);
  function field(suffix: string) {
    const control = panel.querySelector(`[data-insp-control="${entry}/${suffix}"]`)!;
    const tab = control.closest("[data-insp-tab]")!.getAttribute("data-insp-tab");
    panel.querySelector(`[data-insp-tab-btn="${tab}"]`)!.click();
    return control;
  }
  return { client, field, panel };
}

function pick(node: LeadgenComponentNode, id: string, value: unknown) {
  const state = load(node, { live: true });
  touch(state, id);
  return collect(state, spec.bindings, control => {
    expect(control).toBe(id);
    return value;
  }, widget => { throw new Error("Unexpected widget edit " + widget); });
}

it.each(types)("accounts for every %s drawing, shared binding and registered key", type => {
  const entry = entries[type];
  expect(entryForNode(part(type))).toBe(entry);
  const controls = drawn(CATALOGUE.find(item => item.id === entry)!.controls);
  const bound = [...claimed(spec.bindings)].filter(id => id.startsWith(entry + "/"));
  const pending = spec.pending.filter(id => id.startsWith(entry + "/"));
  expect([...bound, ...pending].sort()).toEqual(controls.map(c => c.id).sort());
  expect(Object.keys(PENDING_CONTROLS).filter(id => id.startsWith(entry + "/")).sort()).toEqual([...pending].sort());
  const { panel } = open(part(type));
  for (const control of controls) {
    const field = panel.querySelector(`[data-insp-control="${control.id}"]`)!;
    expect(field.closest("[data-insp-tab]")?.getAttribute("data-insp-tab"), control.id).toBe(control.tab === "Action" ? control.id.endsWith("/show-when") ? "Show when" : "Content" : control.tab);
    expect(field.hasAttribute("data-insp-pending"), control.id).toBe(pending.includes(control.id));
  }
  for (const id of pending) expect(spec.pendingReasons?.[id]?.trim(), id).toBeTruthy();
  for (const [id, binding] of Object.entries(std(entry))) expect(spec.bindings[id]).toEqual(binding);
  for (const id of bound) {
    const binding = spec.bindings[id];
    if (binding?.kind !== "scalar" || binding.key.startsWith("existing:")) continue;
    const key = ALL_KEYS.find(item => item.id === binding.key);
    expect(key?.path, id).toBe(binding.path);
    if (key!.record.startsWith("part-type:")) expect(binding.forTypes).toEqual([key!.record.slice("part-type:".length)]);
    else expect(key!.record).toBe(binding.owner);
  }
});

it.each(types)("keeps the ordered children and a custom width on a live %s", type => {
  const node = part(type);
  const { field } = open(node);
  const lists = type === "Columns" ? ["content/left-column", "content/right-column"] : ["content/parts-inside"];
  const ids = lists.map(suffix => entries[type] + "/" + suffix);
  expect(spec.bindings[ids[0]!]).toMatchObject({ kind: "widget", widget: "list", covers: ids, owns: [], config: { mode: "children" } });
  // W3 (owner gap B4-wf2: "both land in the left column"): Columns lists each part under the column it is drawn in.
  if (type === "Columns") {
    expect(field(lists[0]!).querySelectorAll("li").map(li => li.textContent)).toEqual(["Plan"]);
    expect(field(lists[1]!).querySelectorAll("li").map(li => li.textContent)).toEqual(["Details"]);
  } else {
    expect(field(lists[0]!).querySelectorAll("[data-insp-list] li").map(li => li.textContent)).toEqual(["Plan", "Details"]);
  }
  const custom = field("style/more-placement/width-in-its-row").querySelector('[data-insp-custom-kept][aria-pressed="true"]')!;
  expect(custom.textContent).toBe("Custom (kept)");
  expect(custom.disabled).toBe(true);
});

// The reset label must read both its explicit stored token and the visitor default on an older part.
const layouts = [
  ["Columns", "on-phones", "mobile", "Stack", "stack", "Keep side by side", "keep"],
  ["Columns", "split", "ratio", "50 / 50", "50/50", "60 / 40", "60/40"],
  ["Columns", "align-parts", "align", "Stretch", "stretch", "Centre", "center"],
  ["Columns", "space-between-parts", "gap", "Medium", "m", "Extra small", "xs"],
  ["GridContainer", "columns-on-phones", "columnsMobile", "1", 1, "3", 3],
  ["GridContainer", "columns-on-tablets", "dyn.tablet_columns", "3", 3, "4", 4],
  ["GridContainer", "columns-on-desktop", "columnsDesktop", "3", 3, "5", 5],
  ["GridContainer", "space-between-tiles", "gap", "Medium", "m", "Extra large", "xl"],
  ["GridContainer", "tile-sizes", "sizing", "All the same", "equal", "Fit their content", "auto"],
] as const;

it.each(layouts)("%s %s displays the stored choice, changes one prop and removes it on reset",
  (type, suffix, prop, reset, defaultValue, label, value) => {
    const original = part(type);
    const { client, field } = open(original);
    const control = field("style/" + suffix);
    const selected = () => control.querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option");
    expect(selected()).toBe(reset);
    const withValue = (choice: typeof defaultValue | typeof value) => part(type, prop === "dyn.tablet_columns"
      ? { dyn: { limit: savedLimit, tablet_columns: choice } } : { [prop]: choice });
    const explicit = withValue(defaultValue);
    client.select(explicit);
    expect(selected()).toBe(reset);
    expect(JSON.stringify(client.collect(explicit).record)).toBe(JSON.stringify(explicit));
    const button = control.querySelectorAll("button[data-insp-option]").find(item => item.getAttribute("data-insp-option") === label)!;
    button.click();
    expect(client.changes().map(change => change.path)).toEqual(["props." + prop]);
    const saved = client.collect(explicit);
    expect(saved.changed).toBe(true);
    expect(JSON.stringify(saved.record)).toBe(JSON.stringify(withValue(value)));
    valid(saved.record);
    // A tablet count of 3 is explicit. Reset restores inheritance from desktop.
    if (prop === "dyn.tablet_columns") {
      const { client, field } = open(saved.record);
      pressTabletReset(field("style/columns-on-tablets"));
      expect(client.changes().map(change => change.path)).toEqual(["props.dyn.tablet_columns"]);
      expect(client.collect(saved.record)).toEqual({ changed: true, record: original });
      valid(original);
      return;
    }
    const cleared = pick(saved.record, entries[type] + "/style/" + suffix, reset);
    expect(cleared).toEqual({ changed: true, paths: ["props." + prop], record: original });
    valid(cleared.record);
  });

function pressTabletReset(row: import("./helpers/mini-dom").MiniNode) {
  // MiniNode.click only delivers listeners. Reset uses the DOM onclick property.
  const panel = row.closest("[data-insp-entry]")!;
  Object.assign(panel, { dispatchEvent: (event: Event) => panel.fire(event.type) });
  for (const button of row.querySelectorAll("button")) Object.assign(button, { getClientRects: () => [{}] });
  const reset = row.querySelector("[data-look-reset]")! as unknown as { onclick: ((e: Event) => void) | null };
  reset.onclick!(new Event("click"));
}

it.each([false, true])("Reset clears legacy tablet columns with a current override: %s", current => {
  const original = part("GridContainer", { columnsDesktop: 5 });
  const saved = part("GridContainer", {
    columnsDesktop: 5, columnsTablet: 2, dyn: { limit: savedLimit, ...(current && { tablet_columns: 4 }) },
  });
  const { client, field } = open(saved);
  const row = field("style/columns-on-tablets");
  pressTabletReset(row);
  expect(client.collect(saved)).toEqual({ changed: true, record: original });
  expect(row.querySelector("[data-look-reset]")).toBeNull();
});

it("seeds the registered Columns alignment and gap only when adding a new part", () => {
  const node = part("Columns");
  const { client } = open(node);
  const align = ALL_KEYS.find(key => key.id === "K6a-20")!;
  const gap = ALL_KEYS.find(key => key.id === "K6a-21")!;
  for (const [id, key, vocabulary] of [
    ["part-columns/style/align-parts", align, LEADGEN_STACK_ALIGNS],
    ["part-columns/style/space-between-parts", gap, LEADGEN_GAP_TOKENS],
  ] as const) {
    const binding = spec.bindings[id];
    expect(binding).toMatchObject({ kind: "scalar", key: key.id, path: key.path, forTypes: ["Columns"] });
    expect(binding?.kind === "scalar" && binding.valueMap?.map(choice => choice.stored)).toEqual(vocabulary);
  }
  expect(client.seedNewPart("Columns")).toMatchObject({ align: align.drawnStart, gap: gap.drawnStart });
  expect(client.collect(node)).toEqual({ changed: false, record: node });
});

it("feeds the Grid renderer breakpoint counts, tile sizing and the selected gap", () => {
  const node = part("GridContainer", { columnsDesktop: 2, columnsTablet: 4, columnsMobile: 3, sizing: "auto", gap: "xl" });
  const { client } = open(node);
  const design = getFunnelDesign();
  const html = renderGridContainer(client.collect(node).record, design);
  for (const css of ["--lg-gc-cols-d:2", "--lg-gc-cols-t:4", "--lg-gc-cols-m:3", "gap:" + design.gridContainer.gapXl]) {
    expect(html).toContain(css);
  }
  expect(html).toContain('data-sizing="auto"');
});

it.each(types)("edits the %s limits, Steps colour and screen edge independently", type => {
  const entry = entries[type];
  const dyn = { limit: savedLimit, steps: { colour: "success" }, stick: { to: "bottom" } };
  const node = part(type, { dyn });
  valid(node);
  for (const [suffix, groupPath, input, expected] of [
    ["action/limits-and-reveal/show-at-most", "limit.max", 9, { ...dyn, limit: { ...savedLimit, max: 9 } }],
    ["action/limits-and-reveal/show-at-least", "limit.min", 3, { ...dyn, limit: { ...savedLimit, min: 3 } }],
    ["content/settings-for-the-chosen-way/steps-line-between-the-steps", "steps.colour", "accent", { ...dyn, steps: { colour: "accent" } }],
    ["style/more-placement/stick-to-the-screen", "stick", "No", { limit: savedLimit, steps: dyn.steps }],
  ] as const) {
    const result = pick(node, entry + "/" + suffix, input);
    expect(result).toEqual({ changed: true, paths: ["props.dyn." + groupPath], record: part(type, { dyn: expected }) });
    valid(result.record);
  }
});

it.each(types)("requires a coordinated reset of saved %s one-by-one reveal", type => {
  for (const [remaining, field] of [[{}, "max"], [{ max: 5, gap_s: 0.7 }, "gap_s"]] as const) {
    const saved = part(type, { dyn: { limit: { ...remaining, reveal: "one_by_one" } } });
    valid(saved);
    const reset = part(type, { dyn: { limit: remaining } });
    expect(validateSectionContent({ components: [reset] }).errors).toContainEqual(
      expect.objectContaining({ path: expect.stringMatching(new RegExp("\\.limit\\." + field + "$")) }),
    );
  }
});
