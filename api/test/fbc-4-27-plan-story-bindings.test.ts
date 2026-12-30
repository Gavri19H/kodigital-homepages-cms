import { Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups, dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { ABSENT_IS_DEFAULT, SHOWN_WITH_NOTHING_STORED } from "../src/admin/leadgen/inspector/catalogue-defaults";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { spec, typeMap } from "../src/admin/leadgen/inspector/spec/parts-motion";
import type { Binding, CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });
ensureDynamicRegistered();

const entries = [
  { type: "PlanStages", entry: "part-plan-stages", look: "/style/tabs-look", key: "K7a-74", fieldName: "tabs_look",
    looks: { Pills: "pills", Underline: "underline", Numbers: "numbers", Dots: "dots" } },
  { type: "Story", entry: "part-story", look: "/style/look", key: "K7a-69", fieldName: "look",
    looks: { "Big text": "big_text", "Full-screen photo": "full_screen_photo", Card: "card" } },
] as const;
const spacing = "/style/more-placement/space-above-and-below-overrides-the-section-gap";
const position = "part-timer/style/position";
type Part = { type: string; question_id: string; props: Record<string, unknown> };
interface Inspector {
  select(node: Part): void;
  seedNewPart(type: string): Record<string, unknown>;
  changes(): { path: string }[];
  collect(node: Part): { changed: boolean; record: Part };
}

function nodeFor(type: string, dyn: Record<string, unknown> = {}): Part {
  const tile = dynLibraryTiles().find(tile => tile.defaultType === type);
  if (!tile?.defaultProps) throw new Error("Missing library tile for " + type);
  return { type, question_id: "journey", props: { ...structuredClone(tile.defaultProps), dyn } };
}
function drawn(controls: readonly CatalogueControl[]): string[] {
  return controls.flatMap(control => control.items ? drawn(control.items) : control.t === "note" ? [] : [control.id]);
}
function claims(bindings: Readonly<Record<string, Binding>>, entry: string): string[] {
  return Object.entries(bindings).filter(([id]) => id.startsWith(entry + "/")).flatMap(([id, binding]) =>
    binding.kind === "widget" ? [id, ...binding.covers.filter(other => other !== id)] : [id]);
}
function unexpected(id: string): never { throw new Error("Unexpected collect for " + id); }
function catalogueControl(id: string): CatalogueControl | undefined {
  const find = (controls: readonly CatalogueControl[]): CatalogueControl | undefined => {
    for (const control of controls) {
      const hit = control.id === id ? control : control.items ? find(control.items) : undefined;
      if (hit) return hit;
    }
    return undefined;
  };
  return find(CATALOGUE.find(entry => entry.id === id.slice(0, id.indexOf("/")))!.controls);
}
// C-31 items 3/4 (X1): a row in catalogue-defaults.ts shows its catalogue default pressed when the key is absent;
// picking that default writes nothing and going back to it removes the key (the original bytes).
function absentDefault(id: string): string | undefined {
  if (Object.hasOwn(SHOWN_WITH_NOTHING_STORED, id)) return SHOWN_WITH_NOTHING_STORED[id];
  expect(ABSENT_IS_DEFAULT.has(id), id).toBe(true);
  return catalogueControl(id)!.drawn as string;
}

let html: string;
let script: Script;
beforeAll(() => {
  html = renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, {
    entries: [...entries.map(item => item.entry), "part-timer", "part-table", "part-older"],
  });
  script = new Script(inspectorClientScript());
});
function open(node: Part) {
  const document = miniDocument("<main>" + html + "</main>");
  const groups: Record<string, unknown> = {};
  const window = {
    addEventListener() {},
    __LG_STUDIO_DYN__: { _groups: groups, group(key: string, impl: unknown) { groups[key] = impl; } },
  } as { __LG_INSPECTOR__?: Inspector; __LG_STUDIO_DYN__: object };
  const context = { document, window, Event };
  const stick = dynInspectorGroups().find(group => group.key === "stick")!;
  new Script(stick.script).runInNewContext(context);
  script.runInNewContext(context);
  const client = window.__LG_INSPECTOR__!;
  Object.assign(client, { studio: { selected: () => node, state: () => ({ content: { components: [node] } }), on() {} } });
  client.select(node);
  const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  const pick = (id: string, option: string) => {
    const button = field(id).querySelectorAll("[data-insp-option]")
      .find(item => item.getAttribute("data-insp-option") === option);
    if (!button) throw new Error(`Missing "${option}" in ${id}`);
    button.click();
  };
  return { client, field, pick };
}

describe.each(entries)("$entry", ({ type, entry, look, looks, fieldName, key }) => {
  it("accounts for every catalogue control and resolves the stored part type", () => {
    const ids = drawn(CATALOGUE.find(item => item.id === entry)!.controls);
    const pending = spec.pending.filter(id => id.startsWith(entry + "/"));
    expect(ids).toHaveLength(32);
    expect([...claims(spec.bindings, entry), ...pending].sort()).toEqual(ids.sort());
    for (const id of pending) expect(spec.pendingReasons?.[id], id).toMatch(/^NEEDS: /);
    // The shared std() rows: the 12 earlier rows plus the full-editor mechanisms M01 saved looks, M02 look for the
    // whole funnel, M04 height, M03 side by side, M08 when it finishes and the shared space above and below (with the
    // dynamic lanes on); count pin replaced by the list, from the regenerated spec.
    expect([...new Set(claims(std(entry), entry))].map(id => id.slice(entry.length)).sort()).toEqual([
      "/action/events-it-sends", "/action/name-in-reports", "/action/show-when", "/action/when-it-finishes",
      "/animation/extra-wait-before-it-starts", "/animation/how-it-appears", "/animation/keeps-drawing-attention",
      "/animation/starts", "/content/advanced/part-id", "/content/advanced/raw-part-data", "/content/advanced/saved-looks",
      "/style/look-for-the-whole-funnel", "/style/more-placement/fine-tune-position-up-to-48-px-each-way",
      "/style/more-placement/height", "/style/more-placement/pull-up-over-the-part-above",
      "/style/more-placement/side-by-side-with-the-next-part",
      "/style/more-placement/space-above-and-below-overrides-the-section-gap", "/style/more-placement/width-in-its-row",
    ]);
    const width = entry + "/style/more-placement/width-in-its-row";
    expect(spec.bindings[width]).toEqual(std(entry)[width]);
    expect(spec.bindings[entry + "/action/name-in-reports"]).toMatchObject({ lock: { fields: ["question_key"], when: "live" } });
    expect(spec.bindings[entry + "/animation/how-it-appears"]).toMatchObject({ widget: "timeline", owns: ["props.dyn.motion"] });
    expect(spec.bindings[entry + "/content/values-from-answers"]).toMatchObject({ widget: "values", owns: ["props.dyn.vars"] });
    for (const [id, binding] of Object.entries(spec.bindings)) {
      if (!id.startsWith(entry + "/") || binding.kind !== "scalar" || binding.key.startsWith("existing:")) continue;
      const def = ALL_KEYS.find(item => item.id === binding.key);
      expect(def?.path, id).toBe(binding.path);
      expect(["part", "part-type:" + type], id).toContain(def?.record);
    }
    expect(typeMap[type]).toBe(entry);
    expect(entryForNode(nodeFor(type))).toBe(entry);
  });

  it("checks the library node with the registered section save validator", () => {
    expect(validateSectionContent({ components: [nodeFor(type)] }).errors).toEqual([]);
  });

  it("populates without writing and saves the unchanged JSON byte for byte", () => {
    const node = nodeFor(type, { spacing: { space_above_below: "s" } });
    const before = JSON.stringify(node);
    const { client } = open(node);
    expect(JSON.stringify(node)).toBe(before);
    expect(client.changes()).toEqual([]);
    const saved = client.collect(node);
    expect(saved.changed).toBe(false);
    expect(JSON.stringify(saved.record)).toBe(before);
    expect(collect(load(node, { live: true }), spec.bindings, unexpected, unexpected))
      .toEqual({ record: node, changed: false, paths: [] });
  });

  it("writes one spacing path, validates the setting, and removes it on Section gap", () => {
    const id = entry + spacing;
    const node = nodeFor(type, { spacing: { space_above_below: "s" } });
    const savedText = JSON.stringify(node);
    const validator = dynOptionGroups().find(group => group.key === "spacing")!;
    expect(validator.forTypes).toBe("*");
    const { client, pick } = open(node);
    pick(id, "Extra large");
    const path = ALL_KEYS.find(def => def.id === "K6a-01")!.path;
    const updated = nodeFor(type, { spacing: { space_above_below: "xl" } });
    expect(validator.validate({ space_above_below: "xl" }, updated)).toEqual([]);
    expect(client.changes().map(change => change.path)).toEqual([path]);
    expect(client.collect(node)).toEqual({ changed: true, record: updated });
    expect(JSON.stringify(node)).toBe(savedText);
    const state = load(updated, { live: true });
    touch(state, id);
    const cleared = collect(state, spec.bindings, control => control === id ? "Section gap" : unexpected(control), unexpected);
    expect(cleared).toEqual({ changed: true, paths: [path], record: nodeFor(type, { spacing: {} }) });
  });

  it("shows Custom (kept) for an unmatched stored choice and retains it", () => {
    const node = nodeFor(type, { spacing: { space_above_below: "legacy-gap" } });
    const before = JSON.stringify(node);
    const { client, field } = open(node);
    expect(field(entry + spacing).querySelector('[data-insp-custom-kept][aria-pressed="true"]')?.textContent)
      .toBe("Custom (kept)");
    expect(client.collect(node).changed).toBe(false);
    expect(JSON.stringify(client.collect(node).record)).toBe(before);
  });

  it("accepts the edited library node through the real section validator", () => {
    const node = nodeFor(type);
    const id = entry + look;
    const path = ALL_KEYS.find(def => def.id === key)!.path;
    const before = JSON.stringify(node);
    const fallback = absentDefault(id);
    // The tabs look has none: nothing stored draws another look than Pills (catalogue-defaults.ts SHOWN_WITH_NOTHING_STORED).
    if (type === "PlanStages") expect(fallback).toBeUndefined();
    else expect(Object.keys(looks)).toContain(fallback);
    expect(node.props).not.toHaveProperty(fieldName);
    for (const [option, stored] of Object.entries(looks)) {
      const { client, pick } = open(node);
      pick(id, option);
      if (option === fallback) {
        // The catalogue default on an absent look writes nothing; from a stored look it restores the original bytes.
        expect(client.changes(), option).toEqual([]);
        expect(client.collect(node), option).toEqual({ changed: false, record: node });
        expect(JSON.stringify(client.collect(node).record), option).toBe(before);
        const other = Object.entries(looks).find(([label]) => label !== fallback)!;
        const styled = { ...node, props: { ...node.props, [fieldName]: other[1] } };
        const back = open(styled);
        back.pick(id, option);
        expect(back.client.changes().map(change => change.path), option).toEqual([path]);
        expect(JSON.stringify(back.client.collect(styled).record), option).toBe(before);
        continue;
      }
      expect(client.changes().map(change => change.path), option).toEqual([path]);
      const saved = client.collect(node);
      expect(saved).toEqual({ changed: true, record: { ...node, props: { ...node.props, [fieldName]: stored } } });
      expect(validateSectionContent({ components: [saved.record] }).errors).toEqual([]);
      expect(JSON.stringify(node)).toBe(before);
    }
  });

  it("keeps an unrecognised saved look until a catalogue look is picked", () => {
    const node = nodeFor(type);
    node.props[fieldName] = "older-look";
    const { client, field, pick } = open(node);
    expect(field(entry + look).querySelector('[data-insp-custom-kept][aria-pressed="true"]')?.textContent).toBe("Custom (kept)");
    expect(JSON.stringify(client.collect(node).record)).toBe(JSON.stringify(node));
    // C-31 items 3/4 (X1): picking the catalogue default replaces the unrecognised look by the absent key, which the
    // visitor page draws as that default (catalogue-defaults.ts); any other catalogue look is stored.
    const fallback = absentDefault(entry + look);
    const first = fallback ?? Object.keys(looks)[0]!;
    pick(entry + look, first);
    const { [fieldName]: _older, ...rest } = node.props;
    expect(_older).toBe("older-look");
    const replaced = client.collect(node);
    expect(replaced).toEqual({ changed: true, record: { ...node, props: fallback === undefined ? { ...rest, [fieldName]: looks[first as keyof typeof looks] } : rest } });
    expect(validateSectionContent({ components: [replaced.record] }).errors).toEqual([]);
    const reopened = open(replaced.record);
    expect(reopened.field(entry + look).querySelectorAll('[data-insp-option][aria-pressed="true"]')
      .map(item => item.getAttribute("data-insp-option"))).toEqual([first]);
    const [option, stored] = Object.entries(looks).find(([label]) => label !== first)!;
    const other = open(node);
    other.pick(entry + look, option);
    expect(other.client.collect(node)).toEqual({ changed: true, record: { ...node, props: { ...node.props, [fieldName]: stored } } });
  });

  it("applies the drawn start only when adding a part", () => {
    const node = nodeFor(type);
    const { client } = open(node);
    const seed = client.seedNewPart(type);
    // Slice P08 binds the Story's slide rows with their drawn starts (slides with a 0.5 s fade, story bars, tap to skip
    // and swipe), written only on a new part like the earlier look rows.
    expect(seed).toEqual(type === "PlanStages" ? { tabs_look: "pills", small_bar_fills: true } : {
      look: "big_text", logo_photo_slides: "shown", text_comes: "fades_up_after", photo_motion: "still",
      dyn: { show_as: { mode: "slides", transition: "fade", transition_s: 0.5 } }, story_bars: true,
      visitor_can: ["tap_skip", "swipe"],
    });
    expect(validateSectionContent({ components: [{ ...node, props: { ...node.props, ...seed } }] }).errors).toEqual([]);
    expect(client.collect(node)).toEqual({ changed: false, record: node });
  });
});

it("edits the stage bar and the next button independently and clears a custom label", () => {
  const node = nodeFor("PlanStages");
  const bar = "part-plan-stages/content/a-small-bar-fills-by-stage-25-50";
  const label = "part-plan-stages/action/button-on-the-stages-before-the-last";
  const { client, field } = open(node);
  const toggle = field(bar).querySelector("[data-insp-input]")!;
  toggle.checked = true;
  toggle.fire("change");
  expect(client.changes().map(change => change.path)).toEqual(["props.small_bar_fills"]);
  const withBar = { ...node, props: { ...node.props, small_bar_fills: true } };
  expect(client.collect(node)).toEqual({ changed: true, record: withBar });
  expect(validateSectionContent({ components: [withBar] }).errors).toEqual([]);

  const button = open(withBar);
  const input = button.field(label).querySelector("[data-insp-input]")!;
  input.value = "Next stage";
  input.fire("input");
  const labelled = { ...withBar, props: { ...withBar.props, next_label: "Next stage" } };
  expect(button.client.changes().map(change => change.path)).toEqual(["props.next_label"]);
  expect(button.client.collect(withBar)).toEqual({ changed: true, record: labelled });
  expect(validateSectionContent({ components: [labelled] }).errors).toEqual([]);

  const reset = open(labelled);
  const savedLabel = reset.field(label).querySelector("[data-insp-input]")!;
  savedLabel.value = "";
  savedLabel.fire("input");
  expect(reset.client.collect(labelled)).toEqual({ changed: true, record: withBar });
});

it.each([
  ["style/logo-on-photo-slides", "logo_photo_slides", "Shown", "shown", "Hidden"],
  ["animation/text-comes-in", "text_comes", "Fades up after it", "fades_up_after", "With the slide"],
  ["animation/photo", "photo_motion", "Slow zoom", "slow_zoom", "Still"],
])("saves a Story choice from %s while keeping the slides and gestures", (control, name, option, stored, fallback) => {
  const node = nodeFor("Story");
  node.props.visitor_can = ["swipe"];
  const id = "part-story/" + control;
  const { client, pick } = open(node);
  pick(id, option);
  const edited = { ...node, props: { ...node.props, [name]: stored } };
  expect(client.changes().map(change => change.path)).toEqual(["props." + name]);
  expect(client.collect(node)).toEqual({ changed: true, record: edited });
  expect(validateSectionContent({ components: [edited] }).errors).toEqual([]);

  const reset = open(edited);
  reset.pick(id, fallback);
  const saved = reset.client.collect(edited);
  // C-31 items 3/4 (X1): Still is the photo row's catalogue default (catalogue-defaults.ts), so going back to it removes
  // the key like the other two rows' fallbacks: the original record.
  if (name === "photo_motion") expect(absentDefault(id)).toBe(fallback);
  expect(saved).toEqual({ changed: true, record: node });
  expect(JSON.stringify(saved.record)).toBe(JSON.stringify(node));
  expect(validateSectionContent({ components: [saved.record] }).errors).toEqual([]);
});

it("finds every PlanStages and Story key at the contracted record and path", () => {
  const fields = {
    PlanStages: { "K7a-61": "small_bar_fills", "K7a-62": "next_label", "K7a-63": "stages", "K7a-74": "tabs_look" },
    Story: { "K7a-64": "logo_photo_slides", "K7a-65": "text_comes", "K7a-66": "photo_motion",
      "K7a-67": "visitor_can", "K7a-68": "slides", "K7a-69": "look", "K7a-70": "story_bars" },
  };
  for (const [type, keys] of Object.entries(fields)) {
    for (const [id, field] of Object.entries(keys)) {
      expect(ALL_KEYS.find(def => def.id === id), id).toMatchObject({ record: "part-type:" + type, path: "props." + field });
    }
  }
  expect(ALL_KEYS.find(def => def.id === "K6a-24")).toMatchObject({ record: "part", path: "props.dyn.show_as.pause_while_touched" });
  expect(ALL_KEYS.find(def => def.id === "K7b-03")).toMatchObject({ record: "part", path: "props.dyn.motion.picture_motion" });
});

it("edits Timer Position through the registered Studio group and preserves its other stick settings", () => {
  const stick = { to: "top", arrives: "slides", leave_room: false };
  const node: Part = { type: "Timer", question_id: "offer", props: { timer_id: "t1", dyn: { stick } } };
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const { client, field } = open(node);
  const radios = field(position).querySelectorAll('input[type="radio"]');
  expect(radios.filter(radio => !radio.parentNode!.hidden).map(radio => radio.parentNode!.textContent.trim()))
    .toEqual(["In place", "Stuck to the top", "Stuck to the bottom"]);
  expect(client.collect(node)).toEqual({ changed: false, record: node });
  const choose = (edge: string) => {
    const selected = radios.find(radio => radio.value === edge)!;
    for (const radio of radios) radio.checked = radio === selected;
    selected.fire("change");
  };
  choose("bottom");
  const bottom = { ...stick, to: "bottom" };
  const validator = dynOptionGroups().find(group => group.key === "stick")!;
  expect(validator.validate(bottom, node)).toEqual([]);
  const saved = client.collect(node);
  expect(saved).toEqual({ changed: true, record: { ...node, props: { ...node.props, dyn: { stick: bottom } } } });
  expect(validateSectionContent({ components: [saved.record] }).errors).toEqual([]);
  choose("no");
  // C-31 item 4 (X1): removing the stick group also removes the props.dyn it empties (was dyn {}).
  expect(client.collect(node)).toEqual({ changed: true, record: { ...node, props: { timer_id: "t1" } } });
  expect(stick.to).toBe("top");

  const legacy = { ...node, props: { ...node.props, dyn: { stick: { ...stick, to: "bottom_after_first" } } } };
  const kept = open(legacy);
  const selected = kept.field(position).querySelectorAll('input[type="radio"]').find(radio => radio.checked)!;
  expect(selected.parentNode!.textContent.trim()).toBe("Custom (kept)");
  expect(selected.disabled).toBe(true);
  expect(kept.client.collect(legacy)).toEqual({ changed: false, record: legacy });
});

it("edits a Table cell without losing the neighbouring cell's picked answer", () => {
  const goal = { text: "{{v:goal}} kg", spans: { goal: { var: "answer:goal_weight" } } };
  const node = { type: "Table", question_id: "comparison", props: {
    columns: ["Measure", "Goal"], rows: [[{ text: "Weight" }, goal]],
  } };
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const { client, field } = open(node);
  const input = field("part-table/content/rows").querySelector('input[type="text"]')!;
  expect(input.value).toBe("Weight");
  input.value = "Target weight";
  input.fire("input");
  const saved = client.collect(node);
  expect(saved).toEqual({ changed: true, record: { ...node, props: { ...node.props, rows: [[{ text: "Target weight" }, goal]] } } });
  expect(validateSectionContent({ components: [saved.record] }).errors).toEqual([]);
});

it("protects a live Scratch answer key while a cover pattern changes", () => {
  const scratch = { cover: "accent", saved_as: "gift", hint: true };
  const node = { type: "Stack", question_id: "gift", props: { dyn: { scratch } },
    children: [{ type: "TextBlock", question_id: "message", props: { role: "body", text: "Your gift" } }] };
  const pattern = "part-scratch/style/cover-pattern";
  const state = load(node, { live: true });
  touch(state, "part-scratch/action/saved-as");
  touch(state, pattern);
  const saved = collect(state, spec.bindings, id => id === pattern ? "Sparkles" : unexpected(id), unexpected);
  expect(saved).toEqual({ changed: true, paths: ["props.dyn.scratch.cover_pattern"], record: {
    ...node, props: { dyn: { scratch: { ...scratch, cover_pattern: "sparkles" } } },
  } });
  expect(validateSectionContent({ components: [saved.record] }).errors).toEqual([]);
});

it("edits the icon on older parts that store a glyph and hides it on the text-only error message", () => {
  const id = "part-older/content/still-editable-on-four-older-types/icon-emoji-or-symbol";
  for (const type of ["ReassuranceBadge", "SecureFormBadge", "SuccessState"]) {
    const node = { type, question_id: "old_part", props: type === "SuccessState" ? { message: "Saved" } : { text: "Saved" } };
    const { field, client } = open(node);
    expect(field(id).hidden).toBe(false);
    const glyph = field(id).querySelector("[data-insp-input]")!;
    glyph.value = "✓";
    glyph.fire("input");
    const saved = client.collect(node);
    expect(saved).toEqual({ changed: true, record: { ...node, props: { ...node.props, icon: "✓" } } });
    expect(validateSectionContent({ components: [saved.record] }).errors).toEqual([]);
  }
  const error = { type: "ValidationError", question_id: "invalid", props: { text: "Try again" } };
  const { field, client } = open(error);
  expect(field(id).hidden).toBe(true);
  expect(client.collect(error)).toEqual({ changed: false, record: error });
});
