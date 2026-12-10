import { runInNewContext } from "node:vm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { groups } from "../src/admin/leadgen/dynamic/l2/media";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { renderControl } from "../src/admin/leadgen/inspector/render";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, hasSqlite, makeEnv } from "./helpers/x06-ai-kit";

const source = inspectorWidgets().find(widget => widget.id === "ai-pictures")!.source;
if (source.kind !== "script") throw new Error("Expected the registered ai-pictures script");
const widget = source;
const content = "part-picture-answers/content/";
const uploadId = content + "upload-several", matchesId = content + "match-pictures-to-answers";
const labels = ["25–35", "36–45", "46–55", "56+"];
const values = ["young_adult", "second_group", "46_55", "56_plus"];

function grid() {
  return {
    type: "ImageCardAnswerGrid", question_id: "q_age", question_key: "age", internal_field: "age", answer_type: "enum",
    props: { label: "Age group?", dyn: { answer_media: { tile_size: "large" } } },
    choices: labels.map((label, i) => ({
      label, value: values[i]!, analytics_id: "age_" + i, imageMediaId: "old/" + i + ".png",
      ...(i === 1 ? {} : { image_alt: i === 2 ? "  " : "  Original " + i + "  " }),
    })),
  };
}

function mediaPanel() {
  const group = groups.find(def => def.key === "answer_media")!;
  const document = miniDocument(group.html());
  const register = vi.fn();
  runInNewContext(group.script, { document, window: { __LG_STUDIO_DYN__: { group: register } }, CHOICE_EMOJI_PALETTE: [] });
  const panel = register.mock.calls[0]![1];
  return {
    populate: (record: unknown) => panel.populate(record, document.root),
    collect: (record: unknown) => panel.collect(record, document.root),
    field: (key: string) => document.querySelector('[data-l2="media-' + key + '"]')!,
  };
}

it.each(["ImageCardAnswerGrid", "IconCardAnswerGrid"])("keeps undrawn fields across layout edits and resets on %s", type => {
  const stored = {
    tile_size: "large", future: { bytes: ["  custom  ", null, false] },
    items: { young_adult: { alt: "Stored separately", media: "library/old", kind: "picture" } },
  };
  const record = { ...grid(), type, props: { dyn: { answer_media: structuredClone(stored) } } };
  const before = JSON.stringify(record);
  const panel = mediaPanel();
  panel.populate(record);
  expect(JSON.stringify(record)).toBe(before);
  panel.collect(record);
  expect(JSON.stringify(record)).toBe(before);
  panel.field("size").value = "xl";
  panel.collect(record);
  expect(record.props.dyn.answer_media).toEqual({ ...stored, place: "left", size: "xl" });
  // A different inspector control can update its field after this panel populated.
  record.props.dyn.answer_media.tile_size = "fill_row";
  panel.field("size").value = "m";
  panel.collect(record);
  expect(JSON.stringify(record.props.dyn.answer_media)).toBe(JSON.stringify({ ...stored, tile_size: "fill_row" }));
});

it("keeps undrawn metadata on an editable answer while changing its picture description", () => {
  const record = { type: "ButtonAnswerGroup", choices: grid().choices, props: { dyn: { answer_media: {
    place: "top", tile_size: "small", size: "s", future: ["keep"],
    items: { young_adult: { alt: "old", kind: "picture", library_metadata: { original: true }, media: "old/0.png" } },
  } } } };
  const expected = structuredClone(record);
  expected.props.dyn.answer_media.items.young_adult.alt = "New description";
  const panel = mediaPanel();
  panel.populate(record);
  panel.field("alt").value = "New description";
  panel.collect(record);
  expect(JSON.stringify(record)).toBe(JSON.stringify(expected));
});

it("still clears a panel containing only its own layout settings", () => {
  const record = { ...grid(), props: { dyn: { answer_media: { place: "top", size: "m" } } } };
  const panel = mediaPanel();
  panel.populate(record);
  // The first radio is Left. Clear the checked Top radio as the Studio does on reset.
  for (const radio of panel.field("place").parentNode!.parentNode!.querySelectorAll("input")) radio.checked = false;
  panel.collect(record);
  expect(record.props.dyn).toEqual({});
});

it("reopens an unfamiliar item kind as Custom (kept) and preserves it on a layout edit", () => {
  const item = { kind: "library_animation", source: { id: 17 } };
  const part = { type: "ButtonAnswerGroup", choices: grid().choices, props: { dyn: { answer_media: {
    size: "m", place: "left", items: { young_adult: item },
  } } } };
  const panel = mediaPanel();
  panel.populate(part);
  const kind = panel.field("kind");
  expect(kind.querySelectorAll("option").find(o => o.value === kind.value)?.textContent).toBe("Custom (kept)");
  panel.field("size").value = "l";
  panel.collect(part);
  expect(part.props.dyn.answer_media.items).toEqual({ young_adult: item });
});

function match(names: string[], answers = grid().choices) {
  const document = miniDocument("");
  const files = names.map(name => new File([], name));
  const rows = runInNewContext(widget.script + "\nmatchPicturesToAnswers(files, answers)", {
    document, window: { __LG_INSPECTOR__: { widget() {} } }, files, answers,
  }) as { file: File; answerValue: unknown }[];
  expect(rows.map(row => row.file)).toEqual(files);
  return rows.map(row => row.answerValue);
}

it("reserves matches to a label or saved value before filling unnamed files in order", () => {
  expect(match(["photo1.jpg", "SECOND group.png", "25-35.JPG", "photo2.jpg"])).toEqual([values[2], values[1], values[0], values[3]]);
  expect(match(["01.jpg", "02.jpg", "03.jpg", "04.jpg", "05.jpg"])).toEqual([...values, null]);
  expect(match(["56plus.jpg", "46 55.png", "36_45.PNG", "25-35.jpg"])).toEqual(values.slice().reverse());
  const answers = grid().choices;
  answers[0]!.label = "Red car";
  answers[1]!.label = "Redcar";
  expect(match(["redcar.jpg", "red_car.jpg"], answers)).toEqual([values[1], values[0]]);
});

it("leaves ties for review, including two filenames that both claim one answer", () => {
  const answers = grid().choices;
  answers[2]!.label = "second-group";
  expect(match(["SECOND group.jpg", "25-35.jpg", "young-adult.png", "other.jpg"], answers)).toEqual([null, null, null, values[3]]);
});

function studioCode(start: string, end: string) {
  const from = SECTION_STUDIO_SCRIPT.indexOf(start), to = SECTION_STUDIO_SCRIPT.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error("Missing Studio code at " + start);
  return SECTION_STUDIO_SCRIPT.slice(from, to);
}

function button(root: MiniNode, label: string) {
  const el = root.querySelectorAll("button").find(button => button.textContent.trim() === label && !button.closest("[hidden]"));
  if (!el) throw new Error("Missing button " + label);
  return el;
}
const onePixelPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMwTpsJAAICATNWh+JUAAAAAElFTkSuQmCC", "base64");
function file(name: string, bytes = onePixelPng.length) {
  const data = new Uint8Array(bytes);
  data.set(onePixelPng);
  return new File([data], name, { type: "image/png" });
}
function chosenLabel(row: MiniNode) {
  const select = row.querySelector("select")!;
  return select.querySelectorAll("option").find(option => option.value === select.value)?.textContent;
}
function chooseAnswer(row: MiniNode, label: string) {
  const select = row.querySelector("select")!;
  select.value = select.querySelectorAll("option").find(option => option.textContent === label)!.value;
  select.fire("change");
}

describe.skipIf(!hasSqlite)("bulk pictures in the inspector and media library", () => {
  let db: ReturnType<typeof createDb>;
  let dialog: MiniNode;
  beforeAll(() => {
    registerDynamicLanes([l2]);
    const page = miniDocument(renderSectionStudio({
      public_id: "section", section_name: "Pictures", status: "active", activity: "", vertical: "",
      headline_text: "", subheadline_text: null, continue_mode: "button", address_validation_enabled: false,
      content: { components: [] },
    }, { status: "ok", publishable: true, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0 },
    "", false, 0, false, [], { sectionPublicId: "section", quoteId: null, live: true }));
    dialog = page.getElementById("lg-media-picker")!;
  });
  beforeEach(() => { db = createDb(); });
  afterEach(() => db.close());

  function editor(part = grid()) {
    const env = makeEnv(db, false);
    const controls = CATALOGUE.find(entry => entry.id === "part-picture-answers")!.controls;
    const fields = [uploadId, matchesId].map(id => renderControl(controls.find(c => c.id === id)!, {
      kind: "widget", widget: "ai-pictures", covers: [id], owns: ["choices.$row.imageMediaId", "choices.$row.image_alt"],
    })).join("");
    const document = miniDocument('<main data-insp-root><div data-insp-entry="part-picture-answers"><section data-insp-tab="Content">' +
      fields + '</section></div></main>');
    for (const slot of document.querySelectorAll('[data-insp-widget-slot="ai-pictures"]')) slot.innerHTML = widget.html();
    const picker = document.root.appendChild(dialog.cloneNode(true));
    const initial = structuredClone(part);
    const register = vi.fn(), onInput = vi.fn(), afterModelChange = vi.fn();
    const inspector = { widget: register, onInput };
    let inFlight = 0, peak = 0;
    const fetch = vi.fn(async (path: string, init: RequestInit) => {
      expect(path).toBe("/api/admin/media/upload");
      expect(init).toMatchObject({ method: "POST", credentials: "same-origin" });
      expect(Array.from((init.body as FormData).keys())).toEqual(["file"]);
      peak = Math.max(peak, ++inFlight);
      try { return await admin.request(path, init, env); }
      finally { inFlight--; }
    });
    const sandbox = { document, window: { __LG_INSPECTOR__: inspector }, inspectorApi: inspector, fetch, FormData,
      state: { public_id: "section" },
      afterModelChange, renderChoiceEditor: vi.fn(), selectedNode: () => part, findRef: (id: string) => id === part.question_id && { node: part },
      selectComponent: vi.fn(), deleteSelectedWithUndo: vi.fn(), computeIssues: vi.fn() };
    const studio = runInNewContext([
      widget.script,
      // ENGINE-EXT C11/C12, L1-X10/L1-X12 (adapted by L6b-INT2-1)
      studioCode("  var studioListeners =", "  // Register before"),
      // INT-M19 gate fix: 1874574f (L1-29 Save guard) reads studioSaveButton and guardInspectorSave in the inspectorApi block.
      studioCode("  var studioSaveButton =", "  if (studioSaveButton) {"),
      studioCode("  var inspectorApi = window.__LG_INSPECTOR__", "  var studioBooted"),
      studioCode("  function trimStr(", "\n  function "), studioCode("  function findChoice(", "  function selectedChoiceKey("),
      studioCode("  var mediaPickTarget = null;", "  // --- §5.4 Move to funnel layout"),
      studioCode("  // Media picker chrome.", "  // §6.1.3 keyboard:"), "inspectorApi.studio",
    ].join("\n"), sandbox);
    const client = register.mock.calls[0]![1];
    const slots = [uploadId, matchesId].map(id => ({
      el: document.querySelector('[data-insp-covers="' + id + '"]')!,
      ctx: { controlId: id, owner: "part", live: true, quoteId: null },
    }));
    for (const { el, ctx } of slots) { client.mount(el, ctx); client.populate(part, el, ctx); }
    const panel = document.querySelector('[data-insp-tab="Content"]')!;
    // In the real inspector these bubbling events would mark a binding touched.
    for (const event of ["input", "change"]) panel.addEventListener(event, () => onInput("bubbled"));
    const rows = () => panel.querySelector("tbody")!.children;
    function scratch(draft = structuredClone(initial)) {
      for (const { el, ctx } of slots) client.collect(draft, el, ctx);
      return draft;
    }
    function chooseFiles(files: File[]) {
      const input = panel.querySelector('input[type="file"][multiple]')!;
      expect(input?.getAttribute("accept")).toBe("image/*");
      const open = vi.spyOn(input, "click");
      button(panel, "Choose pictures…").click();
      expect(open).toHaveBeenCalledOnce();
      Object.assign(input, { files });
      input.fire("input");
      input.fire("change");
    }
    function drop(files: File[], root = panel) {
      const zone = button(root, "Drop a set here");
      expect(zone.fire("dragover").defaultPrevented).toBe(true);
      expect(zone.fire("drop", Object.assign({ defaultPrevented: false }, { dataTransfer: { files } })).defaultPrevented).toBe(true);
    }
    return { panel, picker, studio, initial, part, onInput, afterModelChange, fetch, peak: () => peak, rows, scratch, chooseFiles, drop,
      populate: (record: typeof part) => slots.forEach(({ el, ctx }) => client.populate(record, el, ctx)) };
  }
  function library() {
    return db.prepare("SELECT filename, storage_key, size_bytes, width, height FROM media ORDER BY id").all() as
      { filename: string; storage_key: string; size_bytes: number; width: number; height: number }[];
  }

  it("uploads four files in one selection, applies a reviewed swap on Use these and validates the saved tile-only grid", async () => {
    const part = grid();
    part.choices[1]!.image_alt = "Stored portrait";
    part.choices[2]!.image_alt = "Stored landscape";
    expect(validateSectionContent({ components: [part] }).errors).toEqual([]);
    const ui = editor(part);
    expect(JSON.stringify(ui.scratch())).toBe(JSON.stringify(ui.initial));
    const files = ["unrelated.png", "25-35.png", "Second Group.PNG", "56plus.png"].map(name => file(name));
    ui.chooseFiles(files);
    await vi.waitFor(() => expect(button(ui.panel, "Use these").disabled).toBe(false));
    expect(ui.fetch).toHaveBeenCalledTimes(4);
    expect(ui.peak()).toBe(1);
    const stored = library();
    expect(stored.map(row => row.filename)).toEqual(files.map(f => f.name));
    for (const row of stored) expect(row).toMatchObject({ width: 1, height: 1, size_bytes: onePixelPng.length });
    expect(ui.panel.querySelectorAll("th").map(th => th.textContent)).toEqual(["Picture", "Answer"]);
    expect(ui.rows().map(chosenLabel)).toEqual([labels[2], labels[0], labels[1], labels[3]]);
    chooseAnswer(ui.rows()[0]!, labels[0]!);
    expect(ui.rows().map(chosenLabel)).toEqual([labels[0], labels[2], labels[1], labels[3]]);
    expect(JSON.stringify(ui.part)).toBe(JSON.stringify(ui.initial));
    expect(JSON.stringify(ui.scratch())).toBe(JSON.stringify(ui.initial));
    expect(ui.onInput).not.toHaveBeenCalled();
    expect(ui.afterModelChange).not.toHaveBeenCalled();
    button(ui.panel, "Use these").click();
    const expected = structuredClone(ui.initial);
    [0, 2, 1, 3].forEach((answer, i) => { expected.choices[answer]!.imageMediaId = stored[i]!.storage_key; });
    expect(ui.part).toEqual(expected);
    expect(ui.afterModelChange).toHaveBeenCalledTimes(1);
    expect(ui.onInput).toHaveBeenCalledExactlyOnceWith(uploadId);
    const saved = ui.scratch();
    const panel = mediaPanel();
    panel.populate(saved);
    panel.collect(saved);
    expect(JSON.stringify(saved)).toBe(JSON.stringify(expected));
    expect(validateSectionContent({ components: [saved] }).errors).toEqual([]);
    // A later edit to tile size, or an alt this pick already found filled, wins.
    const other = structuredClone(ui.initial);
    other.props.dyn.answer_media.tile_size = "fill_row";
    other.choices[0]!.image_alt = "Edited separately";
    const next = ui.scratch(other);
    panel.collect(next);
    expect(next.props.dyn.answer_media).toEqual({ tile_size: "fill_row" });
    expect(next.choices[0]!.image_alt).toBe("Edited separately");
    expect(next.choices.map(c => c.imageMediaId)).toEqual(saved.choices.map(c => c.imageMediaId));
  });

  it("keeps both successful drops around the 10.5 MB refusal and shows the handler message on its file", async () => {
    const ui = editor();
    ui.drop([file("25-35.png"), file("oversized.png", 10.5 * 1024 * 1024), file("46-55.png")]);
    await vi.waitFor(() => expect(button(ui.panel, "Use these").disabled).toBe(false));
    expect(ui.fetch).toHaveBeenCalledTimes(3);
    expect(ui.peak()).toBe(1);
    expect(ui.rows()[1]!.textContent).toContain("File too large. Maximum size is 10MB.");
    expect(ui.rows()[1]!.querySelector("select")!.disabled).toBe(true);
    expect(ui.part).toEqual(ui.initial);
    const kept = library();
    expect(kept.map(row => row.filename)).toEqual(["25-35.png", "46-55.png"]);
    button(ui.panel, "Use these").click();
    expect(ui.part.choices.map(c => c.imageMediaId)).toEqual([kept[0]!.storage_key, "old/1.png", kept[1]!.storage_key, "old/3.png"]);
    expect(ui.part.choices[1]).toEqual(ui.initial.choices[1]);
    expect(ui.part.choices[2]!.image_alt).toBe(labels[2]);
    expect(ui.scratch()).toEqual(ui.part);
  });

  it("reports an ambiguous label and lets the builder explicitly select either duplicate-valued answer", async () => {
    const part = grid();
    part.choices[0]!.value = part.choices[1]!.value;
    const ui = editor(part);
    ui.drop([file("second-group.png"), file("46-55.png")]);
    await vi.waitFor(() => expect(button(ui.panel, "Use these").disabled).toBe(false));
    expect(ui.rows()[0]!.textContent).toMatch(/multiple|ambiguous|more than one/i);
    chooseAnswer(ui.rows()[0]!, labels[1]!);
    button(ui.panel, "Use these").click();
    expect(part.choices[0]).toEqual(ui.initial.choices[0]);
    expect(part.choices[1]!.image_alt).toBe(labels[1]);
    expect(ui.scratch().choices[1]!.imageMediaId).toBe(library()[0]!.storage_key);
  });

  it("uses the shared Studio picker on a native answer and shows the bytes actually stored by the library", async () => {
    const ui = editor();
    ui.studio.openMediaPicker({ qid: ui.part.question_id, value: { index: 1, value: values[1] } });
    button(ui.picker, "Upload and library").click();
    const svg = new File(['<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><!--' +
      " ".repeat(1024) + '--><circle cx="40" cy="40" r="40"/></svg>'], "second-group.svg", { type: "image/svg+xml" });
    ui.drop([svg], ui.picker);
    await vi.waitFor(() => expect(button(ui.picker, "Use these").disabled).toBe(false));
    const stored = library()[0]!;
    expect(stored.size_bytes).toBeLessThan(svg.size);
    expect(ui.picker.querySelector("[data-picture-matches] tbody")!.textContent).toContain(stored.size_bytes + " bytes");
    expect(ui.part).toEqual(ui.initial);
    button(ui.picker, "Use these").click();
    expect(ui.picker.classList.contains("lg-hidden")).toBe(true);
    expect(ui.scratch().choices[1]).toEqual({ ...ui.initial.choices[1], imageMediaId: stored.storage_key, image_alt: labels[1] });
  });

  it("preflights all matches after answers change and can use the uploaded files on a rebuilt list", async () => {
    const ui = editor();
    ui.drop([file("25-35.png"), file("46-55.png")]);
    await vi.waitFor(() => expect(button(ui.panel, "Use these").disabled).toBe(false));
    ui.part.choices = structuredClone(ui.part.choices.filter((_, index) => index !== 2).reverse());
    const rebuilt = structuredClone(ui.part);
    button(ui.panel, "Use these").click();
    expect(ui.part).toEqual(rebuilt);
    expect(ui.afterModelChange).not.toHaveBeenCalled();
    chooseAnswer(ui.rows()[1]!, labels[3]!);
    button(ui.panel, "Use these").click();
    const stored = library();
    expect(ui.fetch).toHaveBeenCalledTimes(2);
    expect(ui.part.choices.map(c => c.imageMediaId)).toEqual([stored[1]!.storage_key, "old/1.png", stored[0]!.storage_key]);
    expect(ui.scratch(rebuilt)).toEqual(ui.part);
  });

  it("discards a pending review when another part populates the same widget", async () => {
    const ui = editor();
    ui.drop([file("25-35.png")]);
    const other = { ...grid(), question_id: "another" };
    ui.populate(other);
    await vi.waitFor(() => expect(library()).toHaveLength(1));
    expect(ui.rows()).toHaveLength(0);
    expect(ui.onInput).not.toHaveBeenCalled();
    expect(ui.part).toEqual(ui.initial);
    expect(other.choices).toEqual(ui.initial.choices);
  });
});
