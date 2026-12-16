import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { ABSENT_IS_DEFAULT } from "../src/admin/leadgen/inspector/catalogue-defaults";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-content";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import {
  LEADGEN_THEME_ROLES, validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent,
} from "../src/public/leadgen/components/content-schema";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const checkedInCopy = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
const rows: { id: number; public_id: string; content_json: string }[] =
  JSON.parse(readFileSync(existsSync(liveCopy) ? liveCopy : checkedInCopy, "utf8"));
const section = rows.find(row => row.id === 3)!;
const parts = [
  { entry: "part-headline", type: "QuestionHeadline", bind: "section_headline", count: 33, colour: "Theme: Text" },
  { entry: "part-subheadline", type: "Subheadline", bind: "section_subheadline", count: 30, colour: "Theme: Muted text" },
] as const;

function copiedPart(type: string) {
  const content: LeadgenSectionContent = JSON.parse(section.content_json);
  const index = content.components.findIndex(node => node.type === type);
  return { content, index, node: content.components[index]! };
}

function controls(items: readonly CatalogueControl[]): CatalogueControl[] {
  return items.flatMap(item => [...(item.t === "note" || item.t === "group" ? [] : [item]), ...controls(item.items ?? [])]);
}

function unexpected(id: string): never {
  throw new Error("Unexpected read of " + id);
}

interface Inspector {
  select(node: LeadgenComponentNode): void;
  collect(node: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
  changes(): { path: string }[];
  collectOwners(): unknown[];
}

function open(entry: string, node: LeadgenComponentNode) {
  const document = miniDocument(renderInspectorV2(
    { sectionPublicId: section.public_id, quoteId: null, live: true }, { entries: [entry] },
  ));
  const context = { window: {}, document, selectedNode: () => node };
  const client: Inspector = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", context);
  Object.assign(client, { studio: { selected: () => node, state: () => ({ public_id: section.public_id }), on() {} } });
  client.select(node);
  runInNewContext(document.querySelector("script[data-insp-display]")!.textContent, context);
  const panel = document.querySelector(`[data-insp-entry="${entry}"]`)!;
  expect(panel.hidden).toBe(false);
  return { client, field: (path: string) => panel.querySelector(`[data-insp-control="${entry}/${path}"]`)! };
}

describe.each(parts)("$entry", ({ entry, type, bind, count, colour }) => {
  it("accounts for each drawn control once and uses the registered records and paths for every new scalar", () => {
    const drawn = controls(CATALOGUE.find(item => item.id === entry)!.controls);
    expect(drawn).toHaveLength(count);
    const exactSize = entry + "/style/exact-size";
    expect(spec.bindings[exactSize]).toMatchObject({
      kind: "scalar", owner: "part", forTypes: [type], key: "KR7-K2-02", path: "props.dyn.title_appearance.size_px",
    });
    const claimed: string[] = [];
    for (const [id, binding] of Object.entries(spec.bindings)) {
      if (!id.startsWith(entry + "/")) continue;
      claimed.push(id);
      if (binding.kind === "widget") claimed.push(...binding.covers.filter(covered => covered !== id));
      if (binding.kind === "scalar" && !binding.key.startsWith("existing:")) {
        const key = ALL_KEYS.find(def => def.id === binding.key);
        if (id === exactSize) {
          expect(key).toMatchObject({
            record: "part", owner: "4", path: binding.path,
            backs: ["part-headline/style/exact-size", "part-subheadline/style/exact-size"],
          });
        } else {
          expect(key, id).toMatchObject({ path: binding.path, record: binding.owner });
        }
      }
    }
    const pending = spec.pending.filter(id => id.startsWith(entry + "/"));
    expect([...claimed, ...pending].sort()).toEqual(drawn.map(control => control.id).sort());
    const sharedPending = Object.keys(PENDING_CONTROLS).filter(id => id.startsWith(entry + "/"));
    expect(sharedPending.sort()).toEqual([...pending].sort());
    for (const id of pending) expect(spec.pendingReasons?.[id], id).toBeTruthy();
    for (const [id, shared] of Object.entries(std(entry))) expect(spec.bindings[id], id).toEqual(shared);
  });

  it("populates a copied bound part and collects the original section content byte for byte", () => {
    const { content, index, node } = copiedPart(type);
    expect(node.bind).toBe(bind);
    expect(validateSectionContent(content).errors).toEqual([]);
    expect(entryForNode(node)).toBe(entry);
    const original = JSON.stringify(node);
    const { client } = open(entry, node);
    expect(JSON.stringify(node)).toBe(original);
    expect(client.changes()).toEqual([]);
    expect(client.collectOwners()).toEqual([]);
    const untouched = client.collect(node);
    expect(untouched.changed).toBe(false);
    expect(collect(load(node, { live: true }), spec.bindings, unexpected, unexpected))
      .toEqual({ record: node, changed: false, paths: [] });
    content.components[index] = untouched.record;
    expect(JSON.stringify(content)).toBe(section.content_json);
  });

  it("keeps new settings pending whenever the section validator rejects them for this part", () => {
    const { node } = copiedPart(type);
    function checkGroup(group: string, value: object, paths: string[]) {
      const candidate = { ...node, props: { dyn: { [group]: value } } };
      const rejected = validateSectionContent({ components: [candidate] }).errors.some(error =>
        error.path.startsWith(`components[0].props.dyn.${group}`));
      if (rejected) {
        for (const path of paths) expect(spec.pending, path).toContain(entry + "/" + path);
      }
    }
    expect(ALL_KEYS.some(key => key.id === "K6a-02")).toBe(false);
    checkGroup("highlight", { words: ["goal"] }, ["content/highlight-words/btns-1", "content/highlight-words/highlighted"]);
    expect(ALL_KEYS.find(key => key.id === "K6a-04")).toMatchObject({
      record: "part", path: "props.dyn.text_look.look", backs: expect.arrayContaining([entry + "/style/look"]),
    });
    checkGroup("text_look", { look: type === "QuestionHeadline" ? "band" : "strong" }, ["style/look"]);
    if (type === "QuestionHeadline") {
      expect(ALL_KEYS.find(key => key.id === "K6a-03")).toMatchObject({
        record: "part", path: "props.dyn.text_look.weight", drawnStart: "Theme", backs: [entry + "/style/weight"],
      });
      checkGroup("text_look", { weight: "bold" }, ["style/weight"]);
    }
  });

  it("changes only alignment and leaves the section-bound text off the part", () => {
    const { content, index, node } = copiedPart(type);
    const { client, field } = open(entry, node);
    field("style/alignment").querySelector('[data-insp-option="Right"]')!.click();
    const result = client.collect(node);
    expect(result).toEqual({ changed: true, record: { ...node, layout: { align: "end" } } });
    expect(client.changes().map(change => change.path)).toEqual(["layout.align"]);
    expect(client.collectOwners()).toEqual([]);
    content.components[index] = result.record;
    expect(validateSectionContent(content).errors).toEqual([]);
    expect(validateSectionContent({ components: [{ ...result.record, props: { text: "Duplicate section copy" } }] }).errors)
      .toContainEqual(expect.objectContaining({ code: "bound_node_carries_text" }));
    // C-31 items 3/4 (X1): Centre is this row's catalogue default, proven equal to the absent key on the visitor page
    // (catalogue-defaults.ts), so going back to it removes layout.align and the layout it empties: the original bytes.
    expect(ABSENT_IS_DEFAULT.has(entry + "/style/alignment")).toBe(true);
    expect(controls(CATALOGUE.find(item => item.id === entry)!.controls)
      .find(control => control.id === entry + "/style/alignment")!.drawn).toBe("Centre");
    field("style/alignment").querySelector('[data-insp-option="Centre"]')!.click();
    const back = client.collect(node);
    expect(back).toEqual({ changed: false, record: node });
    expect(JSON.stringify(back.record)).toBe(JSON.stringify(node));
  });

  it("switches count-up on by presence, preserves authored timing on repeated enable, and clears only that group", () => {
    const { node } = copiedPart(type);
    const { client, field } = open(entry, node);
    const toggle = field("animation/count-up-when-shown").querySelector("[data-insp-input]")!;
    expect(toggle.checked).toBe(false);
    toggle.checked = true;
    toggle.fire("change");
    const enabled = client.collect(node);
    expect(enabled).toEqual({ changed: true, record: { ...node, props: { dyn: { count_up: {} } } } });
    expect(client.changes().map(change => change.path)).toEqual(["props.dyn.count_up"]);
    expect(validateSectionContent({ components: [enabled.record] }).errors).toEqual([]);

    const spacing = { space_above_below: "s" };
    const configured = { ...node, props: { dyn: { spacing, count_up: { from: 0, seconds: 2.5, in_turn: false } } } };
    expect(validateSectionContent({ components: [configured] }).errors).toEqual([]);
    const state = load(configured, { live: true });
    const id = entry + "/animation/count-up-when-shown";
    touch(state, id);
    expect(collect(state, spec.bindings, () => true, unexpected)).toEqual({ record: configured, changed: false, paths: [] });
    const off = collect(state, spec.bindings, () => false, unexpected);
    expect(off).toEqual({ record: { ...node, props: { dyn: { spacing } } }, changed: true, paths: ["props.dyn.count_up"] });
    expect(validateSectionContent({ components: [off.record] }).errors).toEqual([]);
  });

  it("keeps an old hex through populate and an unrelated edit, and removes only the colour on its inherited option", () => {
    const { node } = copiedPart(type);
    node.design_overrides = { featureColor: "#345678", corners: "rounded" };
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    const original = JSON.stringify(node);
    const { client, field } = open(entry, node);
    const picker = field("style/text-colour").querySelector("select")!;
    expect(picker.querySelectorAll("option[data-insp-colour]").filter(option => !option.hasAttribute("data-insp-absent"))
      .map(option => option.value)).toEqual([...LEADGEN_THEME_ROLES]);
    const custom = picker.querySelector("[data-insp-custom-kept]");
    expect(custom?.textContent).toBe("Custom (kept)");
    expect(custom?.getAttribute("title")).toBe("#345678");
    expect(picker.value).toBe("#345678");
    expect(JSON.stringify(client.collect(node).record)).toBe(original);
    field("style/alignment").querySelector('[data-insp-option="Left"]')!.click();
    expect(client.collect(node).record.design_overrides).toEqual(node.design_overrides);
    const inherited = picker.querySelector("option[data-insp-absent]")!;
    expect(inherited.value).toBe(colour);
    picker.value = inherited.value;
    picker.fire("change");
    expect(client.collect(node)).toEqual({ changed: true,
      record: { ...node, layout: { align: "start" }, design_overrides: { corners: "rounded" } } });
    expect(client.changes().map(change => change.path).sort()).toEqual(["design_overrides.featureColor", "layout.align"]);
    picker.value = "accent";
    picker.fire("change");
    expect(client.collect(node).record.design_overrides).toEqual({ featureColor: "accent", corners: "rounded" });

    const id = entry + "/style/text-colour";
    expect(spec.bindings[id]).toMatchObject({ kind: "scalar", colour: "theme-role", absentOption: colour });
    const state = load(node, { live: true });
    touch(state, id);
    const reset = collect(state, spec.bindings, control => control === id ? colour : unexpected(control), unexpected);
    expect(reset).toEqual({ changed: true, paths: ["design_overrides.featureColor"],
      record: { ...node, design_overrides: { corners: "rounded" } } });
    expect(validateSectionContent({ components: [reset.record] }).errors).toEqual([]);
    expect(JSON.stringify(node)).toBe(original);
  });
});
