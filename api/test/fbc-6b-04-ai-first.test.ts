import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const tabs = ["Create", "Results", "Size and crop", "Upload and library"];
const ctx = { owner: "part", quoteId: null, live: true };

function widgetSource() {
  const def = inspectorWidgets().find(widget => widget.id === "ai-pictures")!;
  if (def.source.kind !== "script") throw new Error("Expected the ai-pictures script widget");
  return def.source;
}

function controls(slot: MiniNode) {
  const buttons = slot.querySelectorAll('[role="tab"]');
  const group = slot.querySelectorAll('[role="group"]').find(el => el.getAttribute("aria-label") === "Add a picture")!;
  return {
    tabs: buttons,
    active: () => buttons.filter(el => el.getAttribute("aria-selected") === "true").map(el => el.textContent),
    visible: () => slot.querySelectorAll('[role="tabpanel"]').filter(el => !el.hidden),
    actions: group.querySelectorAll("button"),
    prompt: slot.querySelector("textarea")!,
  };
}

function mountWidget(available: boolean) {
  const source = widgetSource();
  const document = miniDocument(`<div data-media-ai-generate data-ai-image-available="${available}"></div>
    <div id="slot">${source.html()}</div>`);
  const slot = document.getElementById("slot")!;
  const register = vi.fn(), fetch = vi.fn();
  runInNewContext(source.script, { document, window: { __LG_INSPECTOR__: { widget: register }, fetch }, fetch });
  expect(register).toHaveBeenCalledWith("ai-pictures", expect.any(Object));
  const client = register.mock.calls[0]![1];
  const record = { type: "ImageCardAnswerGrid", props: { old: null }, choices: [{ value: "old", imageMediaId: "old/key" }] };
  const before = JSON.stringify(record);
  client.mount(slot, ctx);
  client.populate(record, slot, ctx);
  return { ...controls(slot), slot, client, fetch, record, before };
}

it("opens on Create and places the three picture actions in catalogue order", () => {
  const ui = mountWidget(true);
  expect(ui.tabs.map(el => el.textContent)).toEqual(tabs);
  expect(ui.active()).toEqual(["Create"]);
  expect(ui.visible()).toEqual([ui.prompt.closest('[role="tabpanel"]')]);
  expect(ui.actions.map(el => el.textContent)).toEqual(["Upload", "Library", "Create with AI"]);
  for (const tab of ui.tabs.slice(1)) {
    tab.click();
    expect(ui.active()).toEqual([tab.textContent]);
    expect(ui.visible()).toHaveLength(1);
  }
  expect(ui.actions[2]!.closest('[role="tabpanel"]')).toBe(ui.visible()[0]);
  ui.actions[2]!.click();
  expect(ui.active()).toEqual(["Create"]);
  expect(ui.prompt.focused).toBe(true);
  const scratch = JSON.parse(ui.before);
  ui.client.collect(scratch, ui.slot, ctx);
  expect(JSON.stringify(scratch)).toBe(ui.before);
  expect(JSON.stringify(ui.record)).toBe(ui.before);
  expect(ui.fetch).toHaveBeenCalledTimes(0);
});

it("explains unavailable AI once and leaves Upload and Library available", () => {
  const ui = mountWidget(false);
  expect(ui.active()).toEqual(["Create"]);
  expect(ui.slot.querySelector("#lg-media-ai-generate")!.disabled).toBe(true);
  ui.tabs[3]!.click();
  expect(ui.actions.map(el => el.disabled)).toEqual([false, false, true]);
  const reasons = ui.slot.querySelectorAll("[data-ai-unavailable]").filter(el => !el.closest("[hidden]"));
  expect(reasons.map(el => el.textContent)).toEqual(["The CMS AI image service is not connected."]);
  ui.actions[2]!.click();
  expect(ui.active()).toEqual(["Upload and library"]);
  expect(ui.fetch).toHaveBeenCalledTimes(0);
});

function section(): StudioSectionView {
  return {
    public_id: "pictures", section_name: "Pictures", status: "active", activity: "", vertical: "",
    headline_text: "", subheadline_text: null, continue_mode: "button", address_validation_enabled: false,
    content: { components: [{
      type: "ImageCardAnswerGrid", question_id: "pictures", choices: [
        { label: "First", value: "a", analytics_id: "first", imageMediaId: "old/key", image_alt: "Existing alt" },
        { label: "Second", value: "b", analytics_id: "second", imageMediaId: "__pending__" },
      ],
    }, {
      type: "ImageBlock", question_id: "photo", props: { source: "media", logoMediaId: "old/photo", alt: "Landscape" },
    }] },
  };
}

const summary = { status: "ok" as const, publishable: true, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0 };

function fragment(script: string, start: string, end: string) {
  const from = script.indexOf(start), to = script.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error(`Missing Studio code between ${start} and ${end}`);
  return script.slice(from, to);
}

// Run the Studio's own canvas click listener, bridge and media handlers with
// the picture boxes from its rendered iframe. Network and redraws are spies.
function studio(available: boolean, pictureRead?: (url: string, init?: RequestInit) => Response | undefined) {
  const view = section(), part = view.content.components[0]!;
  const inspector = { sectionPublicId: view.public_id, quoteId: null, live: true };
  const document = miniDocument(renderSectionStudio(view, summary, "", false, 0, available, [], inspector));
  const canvas = miniDocument(document.getElementById("lg-studio-canvas-frame")!.getAttribute("srcdoc")!);
  const grid = canvas.querySelector('[data-question-id="pictures"][data-component-type="ImageCardAnswerGrid"]')!;
  const photo = canvas.querySelector('[data-question-id="photo"][data-component-type="ImageBlock"]')!;
  Object.assign(grid, { contains: (el: MiniNode) => grid.all().includes(el) });
  const redraw = vi.fn(), fetch = vi.fn(), register = vi.fn();
  // Answer read-only setup separately so the fetch spy counts actual generation calls.
  const requests = pictureRead ? vi.fn(async (url: string, init?: RequestInit) =>
    pictureRead(url, init) ?? fetch(url, init)) : fetch;
  const collectInspectorField = vi.fn();
  const api = { widget: register };
  const script = SECTION_STUDIO_SCRIPT;
  const sandbox = {
    document, canvas, window: { __LG_INSPECTOR__: api, fetch: requests }, fetch: requests, inspectorApi: api,
    selectedQuestionId: null as string | null, selectedChoiceValue: null as string | null, selectedChoiceIndex: null as number | null,
    selectedNode: () => part, selectComponent: (id: string) => { sandbox.selectedQuestionId = id; },
    selectedChoiceKey: () => ({ value: sandbox.selectedChoiceValue, index: sandbox.selectedChoiceIndex }), deleteSelectedWithUndo: vi.fn(), computeIssues: vi.fn(),
    afterModelChange: redraw, renderChoiceEditor: vi.fn(), 
    selectChoice: (id: string, value: string, index: number) => { Object.assign(sandbox, { selectedQuestionId: id, selectedChoiceValue: value, selectedChoiceIndex: index }); },
    typeMeta: (type: string) => ({ choice: type === "ImageCardAnswerGrid" }),
    canvasIsCurrent: () => true, canvasOwns: (el: MiniNode) => el === grid || el === photo,
    findRef: (id: string) => id === part.question_id ? { node: part } : null,
    setChoiceThumb: vi.fn(), collectInspectorField, FormData,
  };
  runInNewContext(widgetSource().script, sandbox);
  runInNewContext([
    // ENGINE-EXT C11/C12, L1-X10/L1-X12 (adapted by L6b-INT2-1)
    fragment(script, "  var studioListeners =", "  // Register before"),
    fragment(script, "  inspectorApi.studio = {", "  var studioBooted"),
    fragment(script, "  function trimStr(", "\n  function "),
    fragment(script, "  function clearChildren(", "\n  function "),
    fragment(script, "  function findChoice(", "  function selectedChoiceKey("),
    fragment(script, "  function choiceKeyOfEl(", "\n  }") + "\n  }",
    fragment(script, "  var mediaPickTarget = null;", "  // --- §5.4 Move to funnel layout"),
    fragment(script, "  function onCanvasClick(ev)", "  // §6.2 inline text editing"),
    fragment(script, "  var imageBlockMediaInput =", "  // §8.3 Content tab:"),
    fragment(script, "  // Media picker chrome.", "  // §6.1.3 keyboard:"),
    "canvas.addEventListener('click', onCanvasClick);",
  ].join("\n"), sandbox);
  const picker = document.getElementById("lg-media-picker")!;
  const ui = controls(picker);
  return { ...ui, part, grid, photo, picker, fetch, requests, redraw, collectInspectorField,
    mediaInput: document.getElementById("lg-imageblock-media")!,
    close: () => document.getElementById("lg-media-picker-close")!.click() };
}

it("opens either answer picture on the second press, reopens on Create, and applies a library pick to its target", async () => {
  const ui = studio(true);
  const before = JSON.stringify(ui.part);
  const image = ui.grid.querySelector(".lg-card-img")!, emptyBox = ui.grid.querySelector(".lg-card-img-placeholder")!;
  image.click(); // picks it (S0, REQUESTS line 2047)
  expect(ui.picker.classList.contains("lg-hidden")).toBe(true);
  image.click();
  expect(ui.picker.classList.contains("lg-hidden")).toBe(false);
  expect(ui.active()).toEqual(["Create"]);
  ui.tabs[3]!.click();
  ui.close();
  expect(ui.picker.classList.contains("lg-hidden")).toBe(true);
  emptyBox.click();
  expect(ui.picker.classList.contains("lg-hidden")).toBe(true);
  emptyBox.click();
  expect(ui.active()).toEqual(["Create"]);
  ui.tabs[3]!.click();
  expect(ui.fetch).toHaveBeenCalledTimes(0);
  expect(JSON.stringify(ui.part)).toBe(before);
  expect(ui.redraw).toHaveBeenCalledTimes(0);

  ui.fetch.mockResolvedValue(Response.json({ media: [{ storage_key: "picked/key", filename: "Picture" }] }));
  ui.actions[1]!.click();
  await vi.waitFor(() => expect(ui.picker.querySelector("[data-media-pick]")).toBeTruthy());
  ui.picker.querySelector("[data-media-pick]")!.click();
  expect(ui.fetch.mock.calls.map(call => call[0])).toEqual(["/api/admin/media"]);
  expect(ui.part.choices![0]).toEqual(JSON.parse(before).choices[0]);
  expect(ui.part.choices![1]).toEqual({ ...JSON.parse(before).choices[1], imageMediaId: "picked/key", image_alt: "Second" });
  expect(ui.picker.classList.contains("lg-hidden")).toBe(true);
  expect(ui.redraw).toHaveBeenCalledTimes(1);
});

it("keeps unavailable generation inert when the Studio click handlers are wired", () => {
  const ui = studio(false);
  ui.grid.querySelector(".lg-card-img")!.click();
  ui.prompt.value = "A blue bicycle";
  ui.prompt.fire("input");
  ui.picker.querySelector("#lg-media-ai-generate")!.click();
  ui.tabs[3]!.click();
  ui.actions[2]!.click();
  ui.close();
  expect(ui.fetch).toHaveBeenCalledTimes(0);
  expect(ui.redraw).toHaveBeenCalledTimes(0);
});

it("opens a standalone Picture on the second press and applies the uploaded picture to its input target", async () => {
  const ui = studio(false);
  ui.photo.querySelector("img")!.click(); // picks it (S0, REQUESTS line 1999)
  expect(ui.picker.classList.contains("lg-hidden")).toBe(true);
  ui.photo.querySelector("img")!.click();
  expect(ui.picker.classList.contains("lg-hidden")).toBe(false);
  expect(ui.active()).toEqual(["Create"]);
  ui.tabs[3]!.click();
  const fileInput = ui.picker.querySelector('input[type="file"]')!;
  const chooseFile = vi.spyOn(fileInput, "click");
  ui.actions[0]!.click();
  expect(chooseFile).toHaveBeenCalledTimes(1);
  expect(ui.fetch).toHaveBeenCalledTimes(0);
  const file = new File(["image"], "picture.png", { type: "image/png" });
  Object.assign(fileInput, { files: [file] });
  // contract C25, L6b-28 filled only the library; S0-0076 (24 Dec, R7-194): one uploaded picture is also taken into the box it was opened from.
  const item = { storage_key: "uploaded/key", filename: file.name };
  ui.fetch.mockResolvedValueOnce(Response.json({ item })).mockResolvedValueOnce(Response.json({ media: [item] }));
  fileInput.fire("change");
  await vi.waitFor(() => expect(ui.picker.querySelector('[data-media-pick="uploaded/key"]')).toBeTruthy());
  await vi.waitFor(() => expect(ui.collectInspectorField).toHaveBeenCalledExactlyOnceWith(ui.mediaInput));
  expect(ui.mediaInput.value).toBe("uploaded/key");
  expect(ui.fetch.mock.calls.map(call => call[0])).toEqual(["/api/admin/media/upload", "/api/admin/media"]);
  expect(ui.fetch.mock.calls[0]![1].body.get("file")).toBe(file);
  expect(ui.picker.classList.contains("lg-hidden")).toBe(true);
});

function pictureRead(url: string, init?: RequestInit) {
  if (url.startsWith("/api/admin/ai/presets?")) {
    return Response.json({ items: [{ id: 1, name: "Photo" }], pagination: { total_pages: 1 } });
  }
  if (url === "/api/admin/sites") return Response.json({ resource: [{ id: "pictures", name: "Pictures" }] });
  if (url !== "/api/admin/ai/image" || init?.method !== "POST") return;
  const { estimate, count, site_id } = JSON.parse(String(init.body));
  if (estimate !== true) return;
  return Response.json({ estimate: site_id
    ? { pictures: count, quota: { used: 0, limit: 50, left: 50, period: "202612" } }
    : { pictures: count, quota: null, quota_note: "Choose a site to see its monthly AI quota." } });
}

function pictureReply(key: string, init: RequestInit) {
  const { id, index, variant } = JSON.parse(String(init.body)).set;
  return Response.json({ storage_key: key, set: { id, index, variant }, quota: { used: 1, limit: 50 } });
}

it("creates a single picture through the existing CMS action only after an explicit click", async () => {
  const ui = studio(true, pictureRead);
  ui.grid.querySelector(".lg-card-img")!.click();
  ui.grid.querySelector(".lg-card-img")!.click();
  ui.picker.querySelector("[data-ai-one]")!.click();
  const create = ui.picker.querySelector("#lg-media-ai-generate")!;
  expect(create.disabled).toBe(true);
  ui.prompt.value = "  A blue bicycle  ";
  ui.prompt.fire("input");
  // contract ai-image-cost-before-create, L6b-07
  expect(create.disabled).toBe(true);
  await vi.waitFor(() => expect(create.disabled).toBe(false));
  expect(ui.picker.querySelector("[data-ai-cost]")!.textContent).toContain("1 picture · 0 of 50");
  expect(ui.fetch).toHaveBeenCalledTimes(0);
  ui.fetch.mockImplementation((_url, init) => pictureReply("created/key", init));
  create.click();
  const use = ui.picker.querySelector("[data-ai-use]")!;
  await vi.waitFor(() => expect(use.disabled).toBe(false));
  expect(ui.redraw).toHaveBeenCalledTimes(0);
  use.click();
  await vi.waitFor(() => expect(ui.redraw).toHaveBeenCalledTimes(1));
  const { id } = JSON.parse(ui.fetch.mock.calls[0]![1].body).set;
  expect(id).toEqual(expect.any(String));
  expect(ui.fetch).toHaveBeenCalledExactlyOnceWith("/api/admin/ai/image", expect.objectContaining({
    method: "POST", body: JSON.stringify({
      site_id: "pictures", presetId: 1,
      set: { kind: "answers", id, description: "A blue bicycle", count: 1, index: 0, variant: "First" },
      alt_text: "First",
    }),
  }));
  expect(ui.part.choices![0]).toMatchObject({ imageMediaId: "created/key", image_alt: "Existing alt" });
});

it("keeps a late creation from picking a picture for a newly opened answer", async () => {
  const ui = studio(true, pictureRead);
  const before = JSON.stringify(ui.part);
  let finish!: (response: Response) => void;
  ui.fetch.mockReturnValue(new Promise<Response>(resolve => { finish = resolve; }));
  ui.grid.querySelector(".lg-card-img")!.click();
  ui.grid.querySelector(".lg-card-img")!.click();
  ui.picker.querySelector("[data-ai-one]")!.click();
  ui.prompt.value = "A blue bicycle";
  ui.prompt.fire("input");
  const create = ui.picker.querySelector("#lg-media-ai-generate")!;
  await vi.waitFor(() => expect(create.disabled).toBe(false));
  create.click();
  ui.close();
  ui.grid.querySelector(".lg-card-img-placeholder")!.click();
  ui.grid.querySelector(".lg-card-img-placeholder")!.click();
  finish(pictureReply("late/key", ui.fetch.mock.calls[0]![1]));
  await new Promise(resolve => setTimeout(resolve, 0));
  // contract ai-image-cost-before-create, L6b-07
  expect(ui.requests).toHaveBeenCalledTimes(5);
  expect(ui.requests.mock.calls.map(([url, init]) =>
    url === "/api/admin/ai/image" ? JSON.parse(String(init?.body)) : url.split("?")[0])).toEqual(expect.arrayContaining([
    "/api/admin/ai/presets", "/api/admin/sites",
    { estimate: true, count: 1, site_id: null }, { estimate: true, count: 1, site_id: "pictures" },
    expect.objectContaining({ set: expect.objectContaining({ index: 0, variant: "First" }) }),
  ]));
  expect(ui.fetch).toHaveBeenCalledTimes(1);
  expect(ui.picker.classList.contains("lg-hidden")).toBe(false);
  expect(JSON.stringify(ui.part)).toBe(before);
  expect(ui.redraw).toHaveBeenCalledTimes(0);
});

it("says in plain words which list could not be loaded, and Try again asks for it", async () => {
  // What src/index.ts answers when a handler throws (seen with an older copy of the data, GET /api/admin/sites).
  let broken = true;
  const ui = studio(true, (url, init) => broken && (url === "/api/admin/sites" || url.startsWith("/api/admin/ai/presets?"))
    ? Response.json({ error: "Internal Server Error" }, { status: 500 }) : pictureRead(url, init));
  ui.grid.querySelector(".lg-card-img")!.click();
  ui.grid.querySelector(".lg-card-img")!.click();
  ui.picker.querySelector("[data-ai-one]")!.click();
  ui.prompt.value = "A blue bicycle";
  ui.prompt.fire("input");
  await vi.waitFor(() => expect(ui.picker.textContent).toContain("Could not load sites."));
  await vi.waitFor(() => expect(ui.picker.textContent).toContain("Could not load image presets."));
  expect(ui.picker.textContent).not.toContain("Internal Server Error");
  broken = false;
  const again = ui.picker.querySelectorAll("button").find(button => button.textContent.trim() === "Try again" && !button.hidden)!;
  again.click();
  await vi.waitFor(() => expect(ui.picker.querySelector("#lg-media-ai-generate")!.disabled).toBe(false));
  expect(ui.picker.textContent).not.toContain("Could not load");
});
