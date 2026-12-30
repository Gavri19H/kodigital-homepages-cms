import { Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import * as slots from "../src/admin/leadgen/dynamic/slots";
import { studioDynClient } from "../src/admin/leadgen/dynamic/studio-slots";
import { inspectorWidgets, widgetServerHtml } from "../src/admin/leadgen/inspector/adapter";
import { inspectorClientScript } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { WidgetBinding } from "../src/admin/leadgen/inspector/types";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const pictureControl = "part-picture/content/picture";
const answerControl = "part-picture-answers/content/pictures";
const poster = "2026/12/07/poster.png";
const clip = "2026/12/07/lesson.webm";
const video = { kind: "video", video: clip, loop: false };

function picture(media?: Record<string, unknown>) {
  return {
    type: "ImageBlock" as const, question_id: "cover", layout: { width: "m" as const },
    props: { source: "media", logoMediaId: poster, alt: "The opening pose", ...(media && { dyn: { media } }) },
  };
}

interface Inspector {
  select(node: LeadgenComponentNode): void;
  populate(entry: string, node: LeadgenComponentNode, target: { row: number }): void;
  collect(node: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
}
interface MediaGroup {
  populate(node: LeadgenComponentNode, root: MiniNode): void;
  collect(node: LeadgenComponentNode, root: MiniNode): void;
}

function studioFunction(name: string): string {
  const start = SECTION_STUDIO_SCRIPT.indexOf("  function " + name + "(");
  const end = SECTION_STUDIO_SCRIPT.indexOf("\n  function ", start + 1);
  if (start < 0 || end < 0) throw new Error("Missing Studio function " + name);
  return SECTION_STUDIO_SCRIPT.slice(start, end);
}

let html: string;
let script: Script;
beforeAll(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  const media = slots.dynInspectorGroups().find(group => group.key === "media")!;
  vi.spyOn(slots, "dynInspectorGroups").mockReturnValue([media]);
  // The part specs are separate lane tasks. Supply their per-use contracts to the real renderer and binder.
  const bindings: Record<string, WidgetBinding> = {
    [pictureControl]: { kind: "widget", widget: "media", covers: [pictureControl],
      config: { path: "props.logoMediaId", mediaGroup: true }, owns: ["props.logoMediaId", "props.dyn.media"] },
    [answerControl]: { kind: "widget", widget: "media", covers: [answerControl],
      config: { path: "choices.$row.imageMediaId" }, owns: ["choices.$row.imageMediaId"] },
  };
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{
    lane: "4", entries: ["part-picture", "part-picture-answers"], bindings, pending: [],
  }]);
  vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([{ ImageBlock: "part-picture", ImageCardAnswerGrid: "part-picture-answers" }]);
  html = renderSectionStudio({
    public_id: "pictures", section_name: "Pictures", status: "active", activity: "", vertical: "",
    headline_text: "", subheadline_text: null, continue_mode: "button", address_validation_enabled: false,
    content: { components: [picture(video)] },
  }, { status: "ok", publishable: true, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0 },
  "", false, 0, true, [], { sectionPublicId: "pictures", quoteId: null, live: true });
  const picker = ["trimStr", "mediaSrc", "setChoiceThumb", "closeMediaPicker", "openMediaPicker", "applyMediaPick"];
  script = new Script(["var mediaPickTarget = null;", ...picker.map(studioFunction),
    studioDynClient()!.script, inspectorClientScript(), "applyMediaPick"].join("\n"));
});
afterAll(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function page() {
  const document = miniDocument(html);
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: Inspector; __LG_STUDIO_DYN__: { _groups: { media: MediaGroup } } };
  const dialog = document.getElementById("lg-media-picker")!;
  const applyPick: (key: string) => void = script.runInNewContext({ document, window, Event });
  function field(id = pictureControl) {
    const slot = document.querySelector(`[data-insp-control="${id}"] [data-insp-widget-slot="media"]`)!;
    return {
      input: slot.querySelector("[data-insp-media-key]")! as MiniNode & { readOnly: boolean },
      thumb: slot.querySelector("[data-insp-media-thumb]")! as MiniNode & { src: string },
      choose: slot.querySelector("[data-insp-media-choose]")!,
      group: slot.querySelector("[data-insp-media-group]")!,
    };
  }
  function pick(input: MiniNode, key: string) {
    // mini-dom's bubbling event entry point is fire(). Run the real pick handler and its callback.
    Object.assign(input, { dispatchEvent(event: Event) {
      expect(event.bubbles).toBe(true);
      input.fire(event.type);
    } });
    applyPick(key);
  }
  return { document, dialog, field, pick, client: window.__LG_INSPECTOR__, media: window.__LG_STUDIO_DYN__._groups.media };
}

function selectKind(root: MiniNode, kind: string) {
  const radios = root.querySelectorAll('input[type="radio"]');
  // mini-dom leaves native radio exclusivity to the test.
  for (const radio of radios) radio.checked = radio.value === kind;
  radios.find(radio => radio.checked)!.fire("change");
}

it("registers one configurable media widget and renders the existing group with one shared AI dialog", () => {
  const widget = inspectorWidgets().find(item => item.id === "media")!;
  expect(widget).toMatchObject({ lane: "4", owns: [], source: { kind: "script" } });
  expect(widgetServerHtml(widget)).toContain(slots.dynInspectorGroups().find(group => group.key === "media")!.html());
  const ui = page();
  expect(ui.document.querySelectorAll('[data-insp-widget-slot="ai-pictures"]')).toEqual([ui.dialog]);
});

it("populates a saved ImageBlock on a clone and returns its exact JSON on an untouched collect", () => {
  const ui = page();
  const populate = vi.spyOn(ui.media, "populate");
  const collect = vi.spyOn(ui.media, "collect");
  const node = picture(video);
  const original = JSON.stringify(node);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  ui.client.select(node);
  const { input, thumb, group } = ui.field();
  const [draft, root] = populate.mock.calls[0]!;
  expect(draft).not.toBe(node);
  expect(draft.props).not.toBe(node.props);
  expect(root).toBe(group);
  expect(JSON.stringify(node)).toBe(original);
  expect(input.value).toBe(poster);
  expect(thumb.src).toBe("/media/" + poster);
  expect(group.hidden).toBe(false);
  const radio = group.querySelector('[value="video"]')!;
  expect(radio.checked).toBe(true);
  const classicRadio = ui.document.querySelector('[data-dyn-group="media"] [value="video"]')!;
  expect(radio.getAttribute("name")).not.toBe(classicRadio.getAttribute("name"));
  const file = group.querySelector('input[type="text"]')!;
  expect(ui.document.getElementById(group.querySelector("label[for]")!.getAttribute("for")!)).toBe(file);
  expect(file.value).toBe(clip);
  expect(group.querySelector('[type="checkbox"]')!.checked).toBe(false);
  const result = ui.client.collect(node);
  expect(result.changed).toBe(false);
  expect(JSON.stringify(result.record)).toBe(original);
  expect(collect).not.toHaveBeenCalled();
});

it("opens the shared picker and saves only its bare storage key, preserving the saved video and alt text", () => {
  const ui = page();
  const collect = vi.spyOn(ui.media, "collect");
  const node = picture(video);
  const original = JSON.stringify(node);
  ui.client.select(node);
  const { input, thumb, choose } = ui.field();
  choose.click();
  expect(ui.dialog.classList.contains("lg-hidden")).toBe(false);
  expect(ui.dialog.querySelector("#lg-media-ai-prompt")!.focused).toBe(true);
  expect(ui.client.collect(node).changed).toBe(false);
  const replacement = "2026/12/09/new-poster.png";
  ui.pick(input, replacement);
  expect(input.getAttribute("data-auto")).toBe("false");
  expect(thumb.src).toBe("/media/" + replacement);
  expect(ui.dialog.classList.contains("lg-hidden")).toBe(true);
  const expected = structuredClone(node);
  expected.props.logoMediaId = replacement;
  const result = ui.client.collect(node);
  expect(result.changed).toBe(true);
  expect(JSON.stringify(result.record)).toBe(JSON.stringify(expected));
  expect(JSON.stringify(node)).toBe(original);
  expect(collect).not.toHaveBeenCalled();
});

it("repeats a collect and lets the operator restore the original key after Studio has accepted the edit", () => {
  const ui = page();
  const node = picture(video);
  ui.client.select(node);
  const { input } = ui.field();
  input.value = "2026/12/09/other.png";
  input.fire("input");
  const edited = ui.client.collect(node);
  expect(edited.changed).toBe(true);
  const retried = ui.client.collect(node);
  expect(retried).toEqual(edited);
  expect(ui.client.collect(retried.record).changed).toBe(false);
  input.value = poster;
  input.fire("input");
  expect(ui.client.collect(retried.record)).toEqual({ changed: true, record: node });
});

it("edits video and loop through the real Media group and removes the group on Picture", () => {
  const ui = page();
  const node = picture();
  ui.client.select(node);
  const { group } = ui.field();
  selectKind(group, "video");
  expect(group.querySelector("[data-video-settings]")!.hidden).toBe(false);
  (group.querySelector("button")! as MiniNode & { onclick(): void }).onclick();
  ui.pick(group.querySelector('input[type="text"]')!, clip);
  const loop = group.querySelector('[type="checkbox"]')!;
  loop.checked = false;
  loop.fire("change");
  const result = ui.client.collect(node);
  expect(result.changed).toBe(true);
  expect(JSON.stringify(result.record)).toBe(JSON.stringify(picture(video)));
  expect(validateSectionContent({ components: [result.record] }).errors).toEqual([]);

  ui.client.select(result.record);
  selectKind(group, "picture");
  expect(ui.client.collect(result.record)).toEqual({ changed: true, record: picture() });
});

it.each(["picture", "video"])("discards a late %s pick after the slot moves to another ImageBlock", target => {
  const ui = page();
  const first = picture(video);
  const second = { ...picture(video), question_id: "second" };
  second.props.logoMediaId = "second.png";
  ui.client.select(first);
  const { input, choose, group } = ui.field();
  const file = group.querySelector('input[type="text"]')!;
  if (target === "picture") choose.click();
  else (group.querySelector("button")! as MiniNode & { onclick(): void }).onclick();
  expect(ui.dialog.classList.contains("lg-hidden")).toBe(false);
  ui.client.select(second);
  expect(ui.dialog.classList.contains("lg-hidden")).toBe(true);
  ui.pick(target === "picture" ? input : file, "late-pick");
  expect(input.value).toBe("second.png");
  expect(file.value).toBe(clip);
  expect(ui.client.collect(second)).toEqual({ changed: false, record: second });
});

it("keeps an unrecognised stored media kind when the operator clears just the picture", () => {
  const ui = page();
  const node = picture({ kind: "legacy", video: clip, oldSetting: 0 });
  ui.client.select(node);
  const { group, input, thumb } = ui.field();
  const custom = group.querySelector("[data-insp-media-custom]")!;
  expect(custom.textContent).toBe("Custom (kept)");
  expect(custom.hidden).toBe(false);
  input.value = "";
  input.fire("input");
  expect(thumb.hidden).toBe(true);
  const expected: LeadgenComponentNode = structuredClone(node);
  delete expected.props!.logoMediaId;
  const result = ui.client.collect(node);
  expect(result.changed).toBe(true);
  expect(JSON.stringify(result.record)).toBe(JSON.stringify(expected));
});

it("keeps auto-logo read-only and a missing picture absent on the next selection", () => {
  const ui = page();
  const auto = { ...picture(), props: { source: "auto_logo", alt: "Site logo" } };
  ui.client.select(auto);
  const { input, choose, group } = ui.field();
  expect(input.readOnly).toBe(true);
  expect(choose.disabled).toBe(true);
  expect(group.hidden).toBe(true);
  choose.click();
  expect(ui.dialog.classList.contains("lg-hidden")).toBe(true);
  input.value = poster;
  input.fire("input");
  expect(ui.client.collect(auto)).toEqual({ record: auto, changed: false });

  const absent = { type: "ImageBlock" as const, question_id: "second" };
  ui.client.select(absent);
  expect(input.readOnly).toBe(false);
  expect(input.value).toBe("");
  expect(choose.disabled).toBe(false);
  expect(group.hidden).toBe(false);
  expect(ui.client.collect(absent)).toEqual({ record: absent, changed: false });
});

it("picks only the bound answer row and leaves an unselected row unbound", () => {
  const ui = page();
  const node = {
    type: "ImageCardAnswerGrid" as const, question_id: "poses", choices: [
      { label: "Standing", value: "stand", analytics_id: "pose_stand", imageMediaId: poster, image_alt: "Standing pose" },
      { label: "Sitting", value: "sit", analytics_id: "pose_sit", imageMediaId: "seated.png", image_alt: "Seated pose" },
    ],
  };
  ui.client.select(node);
  const { input, choose, group } = ui.field(answerControl);
  expect(input.readOnly).toBe(true);
  expect(ui.client.collect(node).changed).toBe(false);
  ui.client.populate("part-picture-answers", node, { row: 1 });
  expect(input.value).toBe("seated.png");
  expect(group.hidden).toBe(true);
  choose.click();
  ui.pick(input, "2026/12/09/seated.png");
  const expected = structuredClone(node);
  expected.choices[1]!.imageMediaId = "2026/12/09/seated.png";
  const result = ui.client.collect(node);
  expect(result.changed).toBe(true);
  expect(JSON.stringify(result.record)).toBe(JSON.stringify(expected));
});
