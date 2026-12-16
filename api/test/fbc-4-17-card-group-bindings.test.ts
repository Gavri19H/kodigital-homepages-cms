import { styleMembers } from "../src/admin/leadgen/inspector/spec/exact-style";
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-layout";
import type { Binding, CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { LEADGEN_THEME_ROLES, validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const entries = ["part-card", "part-group"] as const;
const card: LeadgenComponentNode = {
  type: "CardPanel", question_id: "card", question_key: "summary", layout: { width: "s" },
  props: {
    background: "ghost", radius: "sm", padding: "m", shadow: "none",
    dyn: { card_colour: { colour: "accent", strength: "solid", text: "text_primary" }, limit: { max: 8, min: 2 } },
  },
  children: [{ type: "TextBlock", question_id: "caption", props: { role: "body", text: "Your results" } }],
};
const group: LeadgenComponentNode = {
  type: "Stack", question_id: "group", props: { direction: "horizontal", gap: "s", background: "ghost" },
  children: card.children,
};

function valid(node: LeadgenComponentNode) {
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
}

function fields(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(c => [...(c.t === "note" || c.t === "group" ? [] : [c]), ...fields(c.items ?? [])]);
}

function claims(bindings: Readonly<Record<string, Binding>>): Set<string> {
  return new Set(Object.entries(bindings).flatMap(([id, b]) => b.kind === "widget" ? [id, ...b.covers] : [id]));
}

type Inspector = {
  select(node: LeadgenComponentNode): void;
  populate(entry: string, node: LeadgenComponentNode): void;
  collect(node: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
  changes(): { path: string }[];
};

function open(node: LeadgenComponentNode, entry = entryForNode(node)!) {
  valid(node);
  const before = JSON.stringify(node);
  const document = miniDocument(renderInspectorV2(
    { live: true, sectionPublicId: null, quoteId: null }, { entries: [entry] },
  ));
  const client: Inspector = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: {} });
  if (entry === entryForNode(node)) client.select(node);
  else client.populate(entry, node);
  const panel = document.querySelector(`[data-insp-entry="${entry}"]`)!;
  expect(panel.hidden).toBe(false);
  expect(JSON.stringify(node)).toBe(before);
  expect(client.changes()).toEqual([]);
  const untouched = client.collect(node);
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(before);
  function field(path: string) {
    const element = panel.querySelector(`[data-insp-control="${entry}/${path}"]`)!;
    const tab = element.closest("[data-insp-tab]")!.getAttribute("data-insp-tab");
    panel.querySelector(`[data-insp-tab-btn="${tab}"]`)!.click();
    return element;
  }
  return { client, field };
}

function pick(node: LeadgenComponentNode, id: string, value: unknown) {
  const state = load(node, { live: true });
  touch(state, id);
  return collect(state, spec.bindings, control => {
    expect(control).toBe(id);
    return value;
  }, widget => { throw new Error("Unexpected widget edit " + widget); });
}

it.each(entries)("accounts for each drawn control of %s and checks every registered key against its record", entry => {
  const catalogue = CATALOGUE.find(item => item.id === entry)!;
  const drawn = fields(catalogue.controls);
  const bound = [...claims(spec.bindings)].filter(id => id.startsWith(entry + "/"));
  const pending = spec.pending.filter(id => id.startsWith(entry + "/"));
  expect([...bound, ...pending].sort()).toEqual(drawn.map(c => c.id).sort());
  expect(bound).toEqual(expect.arrayContaining([...claims(std(entry))]));
  const panel = miniDocument(renderInspectorV2(
    { live: true, sectionPublicId: null, quoteId: null }, { entries: [entry] },
  ));
  for (const control of drawn) {
    const rowId = control.inline
      ? Object.keys(styleMembers).find(id => styleMembers[id]![control.inline!] === control.id)!
      : control.id;
    const rendered = panel.querySelector(`[data-insp-control="${rowId}"]`)!;
    expect(rendered.closest("[data-insp-tab]")?.getAttribute("data-insp-tab")).toBe(control.tab);
    expect(rendered.hasAttribute("data-insp-pending"), control.id).toBe(pending.includes(control.id));
  }
  for (const id of pending) expect(spec.pendingReasons?.[id]?.trim(), id).toBeTruthy();
  for (const id of bound) {
    const b = spec.bindings[id];
    if (b?.kind !== "scalar" || b.key.startsWith("existing:")) continue;
    const key = ALL_KEYS.find(item => item.id === b.key);
    expect(key?.path, id).toBe(b.path);
    if (key!.record.startsWith("part-type:")) expect(b.forTypes).toEqual([key!.record.slice("part-type:".length)]);
    else expect(key!.record).toBe(b.owner);
  }
});

it.each([card, group])("opens a live $type, lists its children, and collects the untouched JSON byte for byte", node => {
  const entry = entryForNode(node)!;
  expect(entry).toBe(node.type === "CardPanel" ? "part-card" : "part-group");
  const { field } = open(node);
  expect(field("content/parts-inside").querySelector("[data-insp-list] li")?.textContent).toBe("Your results");
  expect(spec.bindings[entry + "/content/parts-inside"]).toMatchObject({
    kind: "widget", widget: "list", owns: [], config: { mode: "children" },
  });
});

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
it.skipIf(!existsSync(liveCopy))("opens section 43's copied Stack without changing its nested questions", () => {
  const rows: { id: number; content_json: string }[] = JSON.parse(readFileSync(liveCopy, "utf8"));
  const section = JSON.parse(rows.find(row => row.id === 43)!.content_json);
  const stack = section.components[2];
  expect(stack.type).toBe("Stack");
  const before = JSON.stringify(section);
  open(stack);
  expect(JSON.stringify(section)).toBe(before);
});

it("changes only the Card width and clears it on Full, preserving the separate placement width", () => {
  const { client, field } = open(card);
  const width = field("style/width");
  expect(width.querySelector('[aria-pressed="true"]')?.textContent).toBe("Full");
  width.querySelector('[data-insp-option="Large"]')!.click();
  expect(client.changes().map(change => change.path)).toEqual(["props.width"]);
  const result = client.collect(card);
  expect(result.changed).toBe(true);
  expect(JSON.stringify(result.record)).toBe(JSON.stringify({ ...card, props: { ...card.props, width: "l" } }));
  valid(result.record);
  const cleared = pick(result.record, "part-card/style/width", "Full");
  expect(cleared).toEqual({ changed: true, paths: ["props.width"], record: card });
  expect(JSON.stringify(cleared.record)).toBe(JSON.stringify(card));
});

it.each(["ghost", "transparent"])("keeps the Group's unmatched %s background and clears only that key on None", background => {
  const node = { ...group, props: { ...group.props, background } };
  const { client, field } = open(node);
  const bg = field("style/background");
  const custom = bg.querySelector('[data-insp-custom-kept][aria-pressed="true"]')!;
  expect(custom.textContent).toBe(background);
  expect(custom.getAttribute("title")).toBe(background);
  expect(bg.querySelectorAll("[data-exact-custom]")).toHaveLength(1);
  expect(custom.disabled).toBe(true);
  expect(spec.bindings["part-group/style/background"]).toMatchObject({ key: "K6a-19", forTypes: ["Stack"] });
  bg.querySelectorAll("button[data-insp-option]").find(button => button.getAttribute("data-insp-option") === "Soft wash")!.click();
  expect(client.changes().map(change => change.path)).toEqual(["props.background"]);
  const saved = client.collect(node);
  expect(saved.changed).toBe(true);
  expect(saved.record).toEqual({ ...node, props: { ...node.props, background: "wash" } });
  valid(saved.record);
  const reset = pick(saved.record, "part-group/style/background", "None");
  expect(reset).toEqual({ changed: true, paths: ["props.background"], record: {
    ...group, props: { direction: "horizontal", gap: "s" },
  } });
  valid(reset.record as LeadgenComponentNode);
});

it("shows None on a Stack with no props and writes only the chosen Card background", () => {
  const node: LeadgenComponentNode = { type: "Stack", question_id: "empty_group" };
  const { client, field } = open(node);
  const background = field("style/background");
  expect(background.querySelector('[aria-pressed="true"]')?.textContent).toBe("None");
  background.querySelector('[data-insp-option="Card"]')!.click();
  expect(client.changes().map(change => change.path)).toEqual(["props.background"]);
  const saved = client.collect(node);
  expect(saved.changed).toBe(true);
  expect(saved.record).toEqual({ ...node, props: { background: "card" } });
  valid(saved.record);
});

it("shows the renderer defaults for absent and explicitly stored Card and Group props", () => {
  for (const props of [{}, { width: "full", padding: "m", shadow: "md" }]) {
    const { field } = open({ ...card, props });
    for (const [control, label] of [["width", "Full"], ["inner-space", "Medium"], ["shadow", "Medium"]]) {
      expect(field("style/" + control).querySelector('[aria-pressed="true"]')?.textContent).toBe(label);
    }
  }
  for (const props of [{}, { gap: "m", align: "stretch" }]) {
    const { field } = open({ ...group, props });
    expect(field("style/space-between-parts").querySelector('[aria-pressed="true"]')?.textContent).toBe("Medium");
    expect(field("style/align-parts").querySelector('[aria-pressed="true"]')?.textContent).toBe("Stretch");
  }
});

it.each([card, group])("edits limits and the Steps line on a $type without replacing adjacent settings", part => {
  const limit = { min: 2, max: 8, reveal: "one_by_one", gap_s: 0.3 };
  const dyn = { limit, steps: { colour: "border" } };
  const node = { ...part, props: { ...part.props, dyn } };
  const { client, field } = open(node);
  const maximum = field("action/limits-and-reveal/show-at-most").querySelector("input")!;
  expect(maximum.value).toBe("8");
  maximum.value = "14";
  maximum.fire("input");
  expect(client.changes().map(change => change.path)).toEqual(["props.dyn.limit.max"]);
  const saved = client.collect(node).record;
  expect(saved).toEqual({ ...node, props: { ...node.props, dyn: { ...dyn, limit: { ...limit, max: 14 } } } });
  valid(saved);

  const line = field("content/settings-for-the-chosen-way/steps-line-between-the-steps").querySelector("select")!;
  expect(line.value).toBe("border");
  expect(line.querySelectorAll("option").map(option => option.value)).toEqual([...LEADGEN_THEME_ROLES, "Theme: Border"]);
  const id = entryForNode(node) + "/content/settings-for-the-chosen-way/steps-line-between-the-steps";
  const cleared = pick(node, id, "Theme: Border");
  expect(cleared).toEqual({
    changed: true, paths: ["props.dyn.steps.colour"], record: { ...node, props: { ...node.props, dyn: { limit, steps: {} } } },
  });
  valid(cleared.record as LeadgenComponentNode);
});

it.each([card, group])("removes the whole stick setting from a $type when the operator picks No", part => {
  const node = { ...part, props: { ...part.props, dyn: { stick: { to: "bottom_after_first" }, limit: { min: 1 } } } };
  // contract §5, L4-19: a saved edge opens Sticky area. Exercise the Card or Group placement control in its own view.
  const { client, field } = open(node, entryForNode(part)!);
  const stick = field("style/more-placement/stick-to-the-screen");
  expect(stick.querySelector('[aria-pressed="true"]')?.textContent).toBe("After first part");
  stick.querySelector('[data-insp-option="No"]')!.click();
  expect(client.changes().map(change => change.path)).toEqual(["props.dyn.stick"]);
  const saved = client.collect(node);
  expect(saved).toEqual(expect.objectContaining({
    changed: true, record: { ...node, props: { ...node.props, dyn: { limit: { min: 1 } } } },
  }));
  valid(saved.record);
});

it("lets an operator reselect Faint fill on the Card without touching its other settings", () => {
  const { client, field } = open(card);
  const background = field("style/background");
  const faint = background.querySelector('[data-insp-option="Faint fill"]')!;
  expect(faint.getAttribute("aria-pressed")).toBe("true");
  background.querySelector('[data-insp-option="Soft wash"]')!.click();
  expect(client.changes().map(change => change.path)).toEqual(["props.background"]);
  faint.click();
  expect(client.collect(card)).toMatchObject({ changed: false, record: card });
  const fresh = { ...card, props: { background: "card" } };
  const edit = open(fresh);
  edit.field("style/background").querySelector('[data-insp-option="Faint fill"]')!.click();
  expect(edit.client.collect(fresh).record).toEqual({ ...fresh, props: { background: "ghost" } });
});
