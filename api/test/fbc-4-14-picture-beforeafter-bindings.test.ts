import { runInNewContext, Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-content";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

const picture = "part-picture";
const comparison = "part-beforeafter";
const left = "images/before.webp";
const right = "images/after.webp";
const video = { kind: "video", video: "images/intro.webm", loop: false };
function savedCompare() {
  // Include an empty chip list, explicit defaults, and a variable used only by a row.
  return {
    shape: "tall_3_4", right, right_chips: [] as string[], gradient: false, start: 50,
    spans: { row: { var: "answer:level" }, chip: { var: "answer:age" }, weight: { var: "answer:weight" } },
    look: "side_by_side", left_caption: "Starting\r\nweight {{v:weight}}", left_label: "",
    handle_hint: "slides_once_show_moves", handle_colour: "accent", left_chips: ["Age {{v:chip}}"],
    rows_under_pictures: [{ label: "Level", left: "{{v:row}}", right: 5, shown_as: "level_bars" }],
  };
}
function image(entry: string) {
  const dyn = entry === comparison ? { compare: savedCompare() } : { media: { ...video } };
  return {
    type: "ImageBlock" as const, question_id: entry, props: { source: "media", logoMediaId: left, alt: "Walking", dyn },
    design_overrides: { corners: "pill" as const, border_color: "neutral" as const },
  };
}
type ImagePart = ReturnType<typeof image>;
type Group = { populate(node: ImagePart, root: MiniNode): void; collect(node: ImagePart, root: MiniNode): void };
interface Inspector {
  select(node: ImagePart): void;
  collect(node: ImagePart): { record: ImagePart; changed: boolean };
  changes(): { path: string }[];
  collectOwners(): unknown[];
}

function valid(record: unknown) {
  expect(validateSectionContent({ components: [record] }).errors).toEqual([]);
}
function unexpected(id: string): never { throw new Error("Unexpected read of " + id); }

function studioFunction(name: string) {
  const start = SECTION_STUDIO_SCRIPT.indexOf("  function " + name + "(");
  const end = SECTION_STUDIO_SCRIPT.indexOf("\n  function ", start + 1);
  if (start < 0 || end < 0) throw new Error("Missing Studio function " + name);
  return SECTION_STUDIO_SCRIPT.slice(start, end);
}

let html: string;
let dialogTemplate: MiniNode;
let clientScript: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  const ctx = { sectionPublicId: "picture-editor", quoteId: null, live: true };
  const studio = renderSectionStudio({
    public_id: "picture-editor", section_name: "Pictures", status: "active", activity: "", vertical: "",
    headline_text: "", subheadline_text: null, continue_mode: "button", address_validation_enabled: false,
    content: { components: [image(picture), image(comparison)] },
  }, { status: "ok", publishable: true, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0 },
  "", false, 0, true, [], ctx);
  // The real Studio renders these two dialogs consecutively (ui-section-studio.ts:3916–3917).
  const dialogStart = studio.lastIndexOf("<div ", studio.indexOf('id="lg-media-picker"'));
  const dialogEnd = studio.lastIndexOf("<div ", studio.indexOf('id="lg-new-shared-value-modal"'));
  if (dialogStart < 0 || dialogEnd <= dialogStart) throw new Error("Missing Studio media picker");
  dialogTemplate = miniDocument(studio.slice(dialogStart, dialogEnd)).getElementById("lg-media-picker")!;
  html = renderInspectorV2(ctx, { entries: [picture, comparison] });
  const picker = ["trimStr", "mediaSrc", "setChoiceThumb", "closeMediaPicker", "openMediaPicker", "applyMediaPick"];
  clientScript = new Script(["var mediaPickTarget = null;", ...picker.map(studioFunction), inspectorClientScript(),
    "({ client: window.__LG_INSPECTOR__, applyMediaPick: applyMediaPick })"].join("\n"));
}, 30_000);

function open(node: ImagePart) {
  const document = miniDocument("<html><head></head><body>" + html + "</body></html>");
  document.body!.appendChild(dialogTemplate.cloneNode(true));
  const groups: Record<string, Group> = {};
  const scope = { document, Event, window: { __LG_STUDIO_DYN__: {
    _groups: groups, group(key: string, group: Group) { groups[key] = group; },
  } } };
  for (const def of dynInspectorGroups().filter(group => group.key === "media" || group.key === "compare")) {
    runInNewContext("(function () {" + def.script + "}());", scope);
  }
  const { client, applyMediaPick }: { client: Inspector; applyMediaPick(key: string): void } = clientScript.runInNewContext(scope);
  client.select(node);
  const entry = entryForNode(node);
  const panel = document.querySelector('[data-insp-entry="' + entry + '"]')!;
  expect(panel.hidden).toBe(false);
  expect(panel.querySelector("[data-insp-group-error]")?.textContent).toBeUndefined();
  function field(path: string) { return panel.querySelector('[data-insp-control="' + entry + "/" + path + '"]')!; }
  return { client, document, field, applyMediaPick };
}

function leaves(controls: readonly CatalogueControl[]): string[] {
  return controls.flatMap(c => [...(c.t === "note" || c.t === "group" ? [] : [c.id]), ...leaves(c.items ?? [])]);
}
function press(field: MiniNode, label: string) {
  const choice = field.querySelectorAll("[data-insp-option]").find(el => el.getAttribute("data-insp-option") === label);
  expect(choice, label).toBeDefined();
  choice!.click();
}

// R7 A5 adds Exact width and Exact height (K6), then Height on desktop (Y2).
// LIVEFIX-14 adds Column width and Column side space to both ImageBlock panels.
describe.each([[picture, 47], [comparison, 45]] as const)("%s", (entry, count) => {
  it("accounts for the catalogue once, including widget coverage, standard bindings and pending reasons", () => {
    const drawn = leaves(CATALOGUE.find(part => part.id === entry)!.controls);
    for (const [row, key, path] of [
      ["column-width", "KR7-PART-06", "props.dyn.picture.column_width"],
      ["column-side-space", "KR7-PART-07", "props.dyn.picture.column_inset"],
    ] as const) {
      const id = entry + "/style/" + row;
      expect(spec.bindings[id], id).toMatchObject({ kind: "scalar", owner: "part", key, path, forTypes: ["ImageBlock"] });
      expect(ALL_KEYS.find(def => def.id === key), id).toMatchObject({
        record: "part-type:ImageBlock", owner: "6b", path, backs: [picture + "/style/" + row, comparison + "/style/" + row],
      });
    }
    const claims: string[] = [];
    for (const [id, binding] of Object.entries(spec.bindings)) {
      if (!id.startsWith(entry + "/")) continue;
      claims.push(id);
      if (binding.kind === "widget") claims.push(...binding.covers.filter(covered => covered !== id));
      if (binding.kind !== "scalar" || binding.key.startsWith("existing:")) continue;
      const key = ALL_KEYS.find(def => def.id === binding.key);
      expect(key, id).toBeDefined();
      expect(binding.path, id).toBe(key!.path);
      const imageKey = binding.key === "K6b-12" || binding.key.startsWith("KR6-P05-") || binding.key === "KR7-Y2-01" || binding.key === "KR7-Y2-05"
        || binding.key === "KR7-PART-06" || binding.key === "KR7-PART-07"
        || /^KFB3-C-(01|3[0-6])$/.test(binding.key);
      expect(key!.record).toBe(imageKey ? "part-type:ImageBlock" : binding.owner);
      if (binding.key === "KR7-Y2-01") expect(id).toBe("part-picture/style/height-on-desktop");
      if (key!.record === "part-type:ImageBlock") expect(binding.forTypes).toEqual(["ImageBlock"]);
      if (!Object.hasOwn(std(entry), id)) expect(binding.seed).toBe(key!.drawnStart === undefined ? undefined : "drawn");
    }
    const pending = spec.pending.filter(id => id.startsWith(entry + "/"));
    expect(drawn).toHaveLength(count);
    expect([...claims, ...pending].sort()).toEqual(drawn.sort());
    expect(Object.keys(PENDING_CONTROLS).filter(id => id.startsWith(entry + "/")).sort()).toEqual([...pending].sort());
    for (const id of pending) expect(spec.pendingReasons?.[id]).toMatch(/^NEEDS: /);
    for (const [id, binding] of Object.entries(std(entry))) {
      // Brief step 29 (C-15): Picture's More placement › Height is drawn by its Style › Height control.
      if (id === picture + "/style/more-placement/height") {
        expect(spec.bindings[id]).toBeUndefined();
        expect(spec.bindings[picture + "/style/height"]).toMatchObject({ kind: "widget", covers: [picture + "/style/height", id] });
        continue;
      }
      expect(spec.bindings[id]).toEqual(binding);
    }
  });

  it("routes a valid ImageBlock, populates without a write and collects identical JSON", () => {
    const node = image(entry);
    valid(node);
    const original = JSON.stringify(node);
    expect(entryForNode(node)).toBe(entry);
    const { client } = open(node);
    expect(JSON.stringify(node)).toBe(original);
    expect(client.changes()).toEqual([]);
    expect(client.collectOwners()).toEqual([]);
    for (const result of [client.collect(node), collect(load(node, { live: true }), spec.bindings, unexpected, unexpected)]) {
      expect(result.changed).toBe(false);
      expect(JSON.stringify(result.record)).toBe(original);
    }
  });

  it("touches one leaf, validates its mapped value, and clears only the corners override", () => {
    const node = image(entry);
    const id = entry + (entry === picture ? "/style/fit" : "/style/shape");
    const label = entry === picture ? "Whole picture" : "4:3";
    const path = entry === picture ? "props.image_fit" : "props.dyn.compare.shape";
    const expected = structuredClone(node);
    if (expected.props.dyn.compare) expected.props.dyn.compare.shape = "4_3";
    else Object.assign(expected.props, { image_fit: "contain" });
    const state = load(node, { live: true });
    touch(state, id);
    const changed = collect(state, spec.bindings, control => control === id ? label : unexpected(control), unexpected);
    expect(changed).toEqual({ changed: true, paths: [path], record: expected });
    valid(changed.record);
    const { client, field } = open(node);
    press(field(id.slice(entry.length + 1)), label);
    expect(client.collect(node)).toEqual({ changed: true, record: expected });
    press(field("style/corners"), "Funnel default");
    expect(client.collect(node).record).toEqual({ ...expected, design_overrides: { border_color: "neutral" } });
  });
});

it("shows an old pill corner as a saved choice on Before / after until a corner is picked", () => {
  const node = image(comparison);
  const { client, field } = open(node);
  expect(field("style/corners").querySelector('[data-insp-custom-kept][aria-pressed="true"]')?.textContent).toBe("pill");
  expect(field("style/corners").querySelectorAll("[data-exact-custom]")).toHaveLength(1);
  expect(JSON.stringify(client.collect(node).record)).toBe(JSON.stringify(node));
  press(field("style/corners"), "Rounded");
  expect(client.collect(node).record.design_overrides).toEqual({ corners: "rounded", border_color: "neutral" });
});

it("preserves a Picture's custom pixel width when the operator edits its description", () => {
  const node = { ...image(picture), layout: { width: { custom_px: 428 } } };
  valid(node);
  const { client, field } = open(node);
  const rowWidth = field("style/more-placement/width-in-its-row");
  expect(rowWidth.querySelector("[data-insp-custom-kept]")).toBeNull();
  expect(rowWidth.querySelectorAll("[data-exact-custom]")).toHaveLength(1);
  expect(rowWidth.querySelector("[data-exact-custom]")?.getAttribute("aria-pressed")).toBe("true");
  expect(rowWidth.querySelector('[data-inline-key="width"]')?.value).toBe("428");
  const alt = field("content/description-for-screen-readers").querySelector("input")!;
  alt.value = "Walking outdoors";
  alt.fire("input");
  expect(client.collect(node).record).toEqual({ ...node, props: { ...node.props, alt: alt.value } });
});

it("saves the catalogue choices for picture motion and compare appearance with the real validator", () => {
  for (const [entry, field] of [
    [picture, "animation/picture-motion"], [comparison, "style/look"],
    [comparison, "style/handle-colour"], [comparison, "animation/handle-hint"],
  ] as const) {
    const id = entry + "/" + field;
    const binding = spec.bindings[id];
    if (binding?.kind !== "scalar") throw new Error("Missing scalar for " + id);
    const choices = binding.colour === "theme-role"
      ? FUNNEL_TOKEN_ROLES.map(role => ({ option: role, stored: role }))
      : binding.valueMap!;
    for (const { option, stored } of choices) {
      const node = image(entry);
      const state = load(node, { live: true });
      touch(state, id);
      const edit = collect(state, spec.bindings, () => option, unexpected);
      expect(edit.paths.filter(path => path !== binding.path)).toEqual([]);
      const value = binding.path.split(".").reduce<unknown>(
        (parent, key) => (parent as Record<string, unknown> | undefined)?.[key], edit.record,
      );
      expect(value).toBe(option === binding.absentOption ? undefined : stored);
      valid(edit.record);
    }
  }
});

it("shares the library, upload and AI dialog, and edits the actual picture URL and video fields", () => {
  const node = image(picture);
  const ui = open(node);
  const slot = ui.field("content/picture");
  const actions = slot.querySelector("[data-ai-upload]")!.closest('[role="group"]')!;
  expect(actions.querySelectorAll("button").map(button => button.textContent)).toEqual(["Upload", "Library", "Create with AI"]);
  const dialog = ui.document.getElementById("lg-media-picker")!;
  expect(ui.document.querySelectorAll('[data-insp-widget-slot="ai-pictures"]')).toEqual([dialog]);
  const library = vi.fn();
  dialog.querySelector("[data-picture-library]")!.addEventListener("click", library); // renamed by L6b-31 (e23e97f6)
  actions.querySelectorAll("button").find(button => button.textContent === "Library")!.click();
  expect(library).toHaveBeenCalledOnce();
  const file = dialog.querySelector("#lg-media-upload-file")!;
  const upload = vi.fn();
  file.addEventListener("click", upload);
  actions.querySelector("[data-ai-upload]")!.click();
  expect(upload).toHaveBeenCalledOnce();
  expect(file.closest('[role="tabpanel"]')!.hidden).toBe(false);
  actions.querySelector("[data-ai-create]")!.click();
  expect(dialog.querySelector("#lg-media-ai-prompt")!.focused).toBe(true);
  expect(ui.client.collect(node).changed).toBe(false);
  const address = ui.field("content/or-a-web-address").querySelector("input")!;
  Object.assign(address, { dispatchEvent: (event: Event) => address.fire(event.type) });
  ui.applyMediaPick("images/new.webp");
  expect(address.value).toBe("images/new.webp");
  address.value = "https://example.org/cover.webp";
  address.fire("input");
  const loop = ui.field("content/video-and-moving-picture/play-in-a-loop").querySelector("input")!;
  expect(loop.checked).toBe(false);
  const wrappedLoop = slot.querySelector('[data-video-settings] [type="checkbox"]')!;
  Object.assign(wrappedLoop, { dispatchEvent: (event: Event) => wrappedLoop.fire(event.type) });
  loop.checked = true;
  loop.fire("change");
  const edited = ui.client.collect(node).record;
  expect(edited.props).toEqual({ ...node.props, logoMediaId: address.value, dyn: { media: { ...video, loop: true } } });
  valid(edited);
});

it("selects the two comparison pictures independently through their own media targets", () => {
  const node = image(comparison);
  const ui = open(node);
  for (const [name, pick] of [["left-picture-before", "new/left.jpg"], ["right-picture-after", "new/right.jpg"]] as const) {
    const field = ui.field("content/" + name);
    const input = field.querySelector("[data-insp-media-key]")!;
    Object.assign(input, { dispatchEvent: (event: Event) => input.fire(event.type) });
    field.querySelector("[data-insp-media-choose]")!.click();
    ui.applyMediaPick(pick);
  }
  const edited = ui.client.collect(node).record;
  expect(edited.props).toEqual({ ...node.props, logoMediaId: "new/left.jpg", dyn: { compare: { ...savedCompare(), right: "new/right.jpg" } } });
  valid(edited);
});

it("edits a caption and removes a chip through their catalogue rows without losing a row's variable", () => {
  const node = image(comparison);
  const { client, field } = open(node);
  const caption = field("content/left-caption").querySelector('[data-compare-text="left_caption"]')!;
  expect(caption.value).toBe("Starting weight {{v:weight}}");
  const picker = field("content/left-caption").querySelector("[data-dyn-var-target]")!;
  expect(picker.getAttribute("data-dyn-var-target")).toBe(caption.id);
  caption.value = "Distance {{v:row}}";
  caption.setAttribute("data-dyn-spans", JSON.stringify({ row: { var: "answer:distance" } }));
  caption.fire("input");
  const chips = field("content/left-chips-up-to-3");
  chips.querySelectorAll("button").find(button => button.getAttribute("aria-label") === "Remove item 1")!.click();
  const edited = client.collect(node).record;
  const cmp = edited.props.dyn.compare!;
  valid(edited);
  expect(client.collect(node).record).toEqual(edited);
  expect(cmp.left_caption).not.toBe("Distance {{v:row}}");
  expect(cmp.rows_under_pictures).toEqual(savedCompare().rows_under_pictures);
  expect(cmp.left_chips).toEqual([]);
  expect(cmp.spans.row).toEqual({ var: "answer:level" });
  expect(Object.values(cmp.spans)).toContainEqual({ var: "answer:distance" });
  expect(cmp.spans).not.toHaveProperty("chip");
  expect(cmp.spans).not.toHaveProperty("weight");
});

function classicGroup(key: string, node: ImagePart) {
  const def = dynInspectorGroups().find(group => group.key === key)!;
  const document = miniDocument("<body><div data-dyn-group>" + def.html() + "</div></body>");
  const root = document.querySelector("[data-dyn-group]")!;
  const register = vi.fn<(key: string, impl: Group) => void>();
  runInNewContext(def.script, { document, window: { __LG_STUDIO_DYN__: { group: register } } });
  const [registered, group] = register.mock.calls[0]!;
  expect(registered).toBe(key);
  group.populate(node, root);
  return { root, collect: () => group.collect(node, root) };
}

it("preserves the complete classic compare object byte for byte on blur and changes only an edited field", () => {
  const node = image(comparison);
  const saved = node.props.dyn.compare!;
  valid(node);
  const original = JSON.stringify(node);
  const group = classicGroup("compare", node);
  expect(JSON.stringify(node)).toBe(original);
  group.collect();
  expect(node.props.dyn.compare).toBe(saved);
  expect(JSON.stringify(node)).toBe(original);
  group.root.querySelector("#lg-l3-compare-start")!.value = "64";
  group.collect();
  const expected = { ...node, props: { ...node.props, dyn: { compare: { ...saved, start: 64 } } } };
  expect(JSON.stringify(node)).toBe(JSON.stringify(expected));
  group.collect();
  expect(JSON.stringify(node)).toBe(JSON.stringify(expected));
  valid(node);
});

it("leaves empty, legacy and incomplete media settings alone on classic tab changes", () => {
  for (const dyn of [{}, { media: { kind: "legacy" } }, { media: { kind: "picture" } }, { media: { kind: "video" } }]) {
    const node = { ...image(picture), props: { ...image(picture).props, dyn } } as ImagePart;
    const original = JSON.stringify(node);
    for (const key of ["media", "compare"]) classicGroup(key, node).collect();
    expect(JSON.stringify(node)).toBe(original);
  }
});
