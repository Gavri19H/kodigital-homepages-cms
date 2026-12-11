import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { miniDocument } from "./helpers/mini-dom";

const def = inspectorWidgets().find(widget => widget.id === "ai-pictures")!;
const owns = ["choices.$row.imageMediaId", "choices.$row.image_alt"];
const controlId = "part-picture-answers/content/pictures";

function studioCode(start: string, end: string) {
  const from = SECTION_STUDIO_SCRIPT.indexOf(start);
  const to = SECTION_STUDIO_SCRIPT.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error(`Missing Studio code between ${start} and ${end}`);
  return SECTION_STUDIO_SCRIPT.slice(from, to);
}

function editor(alt?: string, label = "Second answer") {
  if (def.source.kind !== "script") throw new Error("Expected the registered ai-pictures script");
  const part = {
    type: "ImageCardAnswerGrid" as const, question_id: "pictures", props: { helper_text: "Original copy" },
    choices: [
      { label: "First answer", value: "twin", analytics_id: "first", imageMediaId: "old/first", image_alt: "First photo" },
      { label, value: "twin", analytics_id: "second", imageMediaId: "__pending__", ...(alt === undefined ? {} : { image_alt: alt }) },
    ],
  };
  const view: StudioSectionView = {
    public_id: "pictures", section_name: "Pictures", status: "active", activity: "", vertical: "",
    headline_text: "", subheadline_text: null, continue_mode: "button", address_validation_enabled: false,
    content: { components: [part] },
  };
  const summary = { status: "ok" as const, publishable: true, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0 };
  const document = miniDocument(renderSectionStudio(view, summary, "", false, 0, true, [], {
    sectionPublicId: view.public_id, quoteId: null, live: true,
  }));
  const dialog = document.getElementById("lg-media-picker")!;
  // Supply the part binding in the same position as a bound inspector control.
  const slot = document.createElement("div");
  slot.setAttribute("data-insp-widget-slot", def.id);
  slot.setAttribute("data-insp-covers", controlId);
  slot.innerHTML = def.source.html();
  document.querySelector("[data-insp-root]")!.appendChild(slot);
  const initial = structuredClone(part);
  const state = load(initial, { live: true });
  const widget = vi.fn(), onInput = vi.fn((id: string) => touch(state, id));
  const inspector = { widget, onInput };
  const fetch = vi.fn();
  // Use the real bridge, choice lookup (including duplicate values), endpoints'
  // response handling, dirty event and button listeners. Only I/O and redraws are stubs.
  const studio = runInNewContext([
    def.source.script,
    // ENGINE-EXT C11/C12, L1-X10/L1-X12 (adapted by L6b-INT2-1)
    studioCode("  var studioListeners =", "  // Register before"),
    // INT-M19 gate fix: 1874574f (L1-29 Save guard) reads studioSaveButton and guardInspectorSave in the inspectorApi block.
    studioCode("  var studioSaveButton =", "  if (studioSaveButton) {"),
    studioCode("  var inspectorApi = window.__LG_INSPECTOR__", "  var studioBooted"),
    studioCode("  function markDirty()", "\n"),
    "function afterModelChange() { markDirty(); }",
    studioCode("  function trimStr(", "\n  function "),
    studioCode("  function clearChildren(", "\n  function "),
    studioCode("  function findChoice(", "  function selectedChoiceKey("),
    studioCode("  var mediaPickTarget = null;", "  // --- §5.4 Move to funnel layout"),
    studioCode("  // Media picker chrome.", "  // §6.1.3 keyboard:"),
    "inspectorApi.studio",
  ].join("\n"), {
    document, window: { __LG_INSPECTOR__: inspector }, inspectorApi: inspector, fetch, FormData,
    state: { public_id: view.public_id },
    selectedNode: () => part, findRef: (qid: string) => qid === part.question_id && { node: part },
    selectComponent: vi.fn(), deleteSelectedWithUndo: vi.fn(), computeIssues: vi.fn(),
    renderDirtyIndicator: vi.fn(), renderChoiceEditor: vi.fn(),
    // FIX-X8's picture checks wait 400 ms on a browser timer before reading (ai-pictures.ts); a stub here, like the I/O.
    setTimeout: vi.fn(), clearTimeout: vi.fn(),
  });
  const client = widget.mock.calls[0]![1];
  const ctx = { owner: "part", quoteId: null, live: true, controlId, row: 1 };
  client.mount(slot, ctx);
  client.populate(part, slot, ctx);

  const action = (name: string) => slot.querySelectorAll('[role="group"] button').find(el => el.textContent === name)!;
  function scratch(record = structuredClone(initial)) {
    client.collect(record, slot, ctx);
    return record;
  }
  function result() {
    return collect(state, { [controlId]: { kind: "widget", widget: def.id, covers: [controlId], owns: def.owns, row: ctx.row } },
      () => { throw new Error("Unexpected scalar read"); }, (_id, draft) => client.collect(draft, slot, ctx));
  }
  async function browse() {
    fetch.mockResolvedValueOnce(Response.json({ media: [{ storage_key: "library/key", alt_text: "Library metadata" }] }));
    action("Library").click();
    expect(dialog.classList.contains("lg-hidden")).toBe(false);
    const selector = '[data-media-pick="library/key"]';
    await vi.waitFor(() => expect(dialog.querySelector(selector)).toBeTruthy());
    return dialog.querySelector(selector)!;
  }
  return { action, browse, dialog, document, fetch, initial, onInput, part, result, scratch, studio };
}

it("declares only the picked answer's two fields and the Picture part's two crop settings", () => {
  // contract fn-ai-pictures crop, L6b-31
  expect(def.owns).toEqual([...owns, "props.dyn.picture.crop_to", "props.dyn.picture.crop.focus"]);
});

it("leaves scratch byte-identical and the binding untouched after browsing and closing", async () => {
  const ui = editor();
  await ui.browse();
  ui.dialog.querySelector("#lg-media-picker-close")!.click();
  expect(ui.dialog.classList.contains("lg-hidden")).toBe(true);
  expect(ui.fetch.mock.calls.map(([url]) => url)).toEqual(["/api/admin/media"]);
  expect(ui.onInput).not.toHaveBeenCalled();
  expect(JSON.stringify(ui.part)).toBe(JSON.stringify(ui.initial));
  expect(JSON.stringify(ui.scratch())).toBe(JSON.stringify(ui.initial));
  expect(ui.result()).toEqual({ record: ui.initial, changed: false, paths: [] });
});

it.each([
  { name: "missing alt", alt: undefined, label: "Second answer", expectedAlt: "Second answer" },
  { name: "whitespace alt", alt: "  ", label: "Second answer", expectedAlt: "Second answer" },
  { name: "empty label", alt: "", label: "", expectedAlt: "library/key" },
  { name: "stored alt", alt: "  Handwritten alt  ", label: "Second answer", expectedAlt: "  Handwritten alt  " },
])("collects the Studio library pick on the second twin with $name", async ({ alt, label, expectedAlt }) => {
  const ui = editor(alt, label);
  (await ui.browse()).click();
  const expected = structuredClone(ui.initial);
  Object.assign(expected.choices[1]!, { imageMediaId: "library/key", image_alt: expectedAlt });
  expect(ui.part).toEqual(expected);
  expect(ui.onInput).toHaveBeenCalledExactlyOnceWith(controlId);

  // Even if the legacy editor normalises other fields, the widget only collects the pick.
  ui.part.props.helper_text = "Normalised copy";
  ui.part.choices[0]!.imageMediaId = "unrelated/picture";
  ui.part.choices[1]!.analytics_id = "normalised-id";
  expect(JSON.stringify(ui.scratch())).toBe(JSON.stringify(expected));
  const paths = ["choices.1.imageMediaId"];
  if (alt !== expectedAlt) paths.push("choices.1.image_alt");
  expect(ui.result()).toEqual({ record: expected, changed: true, paths });
  if (alt === expectedAlt) {
    const draft = structuredClone(ui.initial);
    draft.choices[1]!.image_alt = "Alt edited separately";
    expect(ui.scratch(draft).choices[1]!.image_alt).toBe("Alt edited separately");
  }
});

it.each(["Upload", "Create with AI"])("collects a confirmed %s through the same row binding", async action => {
  const ui = editor();
  const key = "new/picture";
  ui.action(action).click();
  expect(ui.dialog.classList.contains("lg-hidden")).toBe(false);
  if (action === "Upload") {
    ui.fetch.mockResolvedValueOnce(Response.json({ item: { storage_key: key } }));
    const input = ui.dialog.querySelector("#lg-media-upload-file")!;
    Object.assign(input, { files: [new File(["image"], "test.png", { type: "image/png" })] });
    input.fire("change");
  } else {
    ui.dialog.querySelector("[data-ai-one]")!.click();
    ui.fetch
      .mockResolvedValueOnce(Response.json({ items: [{ id: 1, name: "Photo" }], pagination: { total_pages: 1 } }))
      .mockResolvedValueOnce(Response.json({ resource: [{ id: "pictures", name: "Pictures" }] }))
      .mockResolvedValueOnce(Response.json({ estimate: { pictures: 1, quota: null, quota_note: "Choose a site to see its monthly AI quota." } }))
      .mockResolvedValueOnce(Response.json({ estimate: { pictures: 1, quota: { used: 0, limit: 50, left: 50, period: "202612" } } }))
      .mockImplementationOnce(async (_url, init) => {
        const { id, index, variant } = JSON.parse(init.body).set;
        return Response.json({ storage_key: key, set: { id, index, variant }, quota: { used: 1, limit: 50 } });
      });
    const prompt = ui.dialog.querySelector("#lg-media-ai-prompt")!;
    prompt.value = "A bicycle";
    prompt.fire("input");
    const create = ui.dialog.querySelector("#lg-media-ai-generate")!;
    await vi.waitFor(() => expect(create.disabled).toBe(false));
    create.click();
    // contract ai-set-review-ui, L6b-07
    const use = ui.dialog.querySelector("[data-ai-use]")!;
    await vi.waitFor(() => expect(use.disabled).toBe(false));
    expect(ui.onInput).not.toHaveBeenCalled();
    expect(ui.part).toEqual(ui.initial);
    expect(ui.result()).toEqual({ record: ui.initial, changed: false, paths: [] });
    use.click();
  }
  await vi.waitFor(() => expect(ui.onInput).toHaveBeenCalledExactlyOnceWith(controlId));
  const expected = structuredClone(ui.initial);
  Object.assign(expected.choices[1]!, { imageMediaId: key, image_alt: "Second answer" });
  expect(ui.part).toEqual(expected);
  expect(ui.result()).toEqual({ record: expected, changed: true, paths: ["choices.1.imageMediaId", "choices.1.image_alt"] });
});

it("keeps a subsequent input-target pick out of a cancelled answer binding", async () => {
  const ui = editor();
  await ui.browse();
  ui.dialog.querySelector("#lg-media-picker-close")!.click();
  const input = ui.document.createElement("input"), onpick = vi.fn();
  ui.studio.openMediaPicker({ input, onpick });
  ui.studio.applyMediaPick("logo/key");
  expect(input.value).toBe("logo/key");
  expect(input.getAttribute("data-auto")).toBe("false");
  expect(onpick).toHaveBeenCalledTimes(1);
  expect(ui.onInput).not.toHaveBeenCalled();
  expect(JSON.stringify(ui.scratch())).toBe(JSON.stringify(ui.initial));
});

it("preserves a later Studio pick when collecting the same answer again", async () => {
  const ui = editor();
  (await ui.browse()).click();
  ui.studio.openMediaPicker({ qid: ui.part.question_id, value: { index: 1, value: "twin" } });
  ui.studio.applyMediaPick("latest/key");
  expect(ui.part.choices[1]!.imageMediaId).toBe("latest/key");
  expect(ui.scratch(structuredClone(ui.part))).toEqual(ui.part);
  expect(ui.result().record).toEqual(ui.part);
});
