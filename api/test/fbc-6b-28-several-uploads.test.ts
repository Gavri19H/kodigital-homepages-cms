import { runInNewContext } from "node:vm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { renderControl } from "../src/admin/leadgen/inspector/render";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { picturePerAnswerBinding as binding } from "../src/admin/leadgen/inspector/widgets/ai-pictures";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import * as foundation from "../src/public/leadgen/dynamic/f";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { answerRefNames } from "../src/public/leadgen/dynamic/l1/answer-key";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { validatePicture } from "../src/public/leadgen/dynamic/l2/media";
import * as l6 from "../src/public/leadgen/dynamic/l6";
import { registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, hasSqlite, makeEnv } from "./helpers/x06-ai-kit";

const tableId = "part-picture/content/picture-for-each-answer";
const path = "props.dyn.picture.per_answer";
const names = ["25-35.jpg", "36-45.jpg", "46-55.jpg", "56plus.jpg"];
const labels = ["25–35", "36–45", "46–55", "56+"];
const values = ["young", "middle", "older", "senior"];
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMwTpsJAAICATNWh+JUAAAAAElFTkSuQmCC", "base64");
const refused = "too-large.png";
function file(name: string) {
  const bytes = new Uint8Array(name === refused ? 10.5 * 1024 * 1024 : png.length);
  bytes.set(png);
  return new File([bytes], name, { type: "image/png" });
}
// Filename order deliberately differs from answer order. The refusal sits between successes.
const shuffled = [names[2]!, refused, names[0]!, names[3]!, names[1]!];
const selection = () => shuffled.map(file);
function grid() {
  return { type: "ImageCardAnswerGrid", question_id: "ages", question_key: "age", internal_field: "age_bucket",
    answer_type: "enum", props: { label: "Age range" }, choices: labels.map((label, i) => ({
      label, value: values[i]!, analytics_id: "age_" + i, imageMediaId: "old/" + i, image_alt: "Original " + i,
    })) };
}
const keptRow = { answer: "answer:age", value: "archived", media: "old/other.png", alt: "Older stored wording" };
function picture(rows = [keptRow]) {
  return { type: "ImageBlock", question_id: "portrait", props: { source: "media", logoMediaId: "old/portrait",
    alt: "Base picture", dyn: { picture: { picture_changes: true, crop_to: "centre", shadow: "soft", per_answer: rows } } } };
}
type Part = ReturnType<typeof grid> | ReturnType<typeof picture>;
function studioCode(start: string, end: string) {
  const from = SECTION_STUDIO_SCRIPT.indexOf(start), to = SECTION_STUDIO_SCRIPT.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error("Missing Studio code at " + start);
  return SECTION_STUDIO_SCRIPT.slice(from, to);
}
function button(root: MiniNode, name: string) {
  const el = root.querySelectorAll("button").find(el => el.textContent.trim() === name && !el.closest("[hidden]"));
  expect(el, name).toBeDefined();
  return el!;
}
function choose(root: MiniNode, trigger: string, files: File[]) {
  const inputs = root.querySelectorAll('input[type="file"]');
  const clicks = inputs.map(el => vi.spyOn(el, "click"));
  button(root, trigger).click();
  expect(clicks.reduce((sum, spy) => sum + spy.mock.calls.length, 0)).toBe(1);
  const input = inputs[clicks.findIndex(spy => spy.mock.calls.length)]!;
  expect(input.getAttribute("accept")).toBe("image/*");
  expect(input.hasAttribute("multiple"), trigger + " must accept a whole selection").toBe(true);
  clicks.forEach(spy => spy.mockRestore());
  Object.assign(input, { files });
  input.fire("input");
  input.fire("change");
}
function reviewed(root: MiniNode) {
  return root.querySelectorAll("tbody tr").filter(row => row.querySelector("select"));
}
function match(row: MiniNode) {
  const select = row.querySelector("select")!;
  return select.querySelectorAll("option").find(option => option.value === select.value)?.textContent;
}
function changeMatch(row: MiniNode, label: string) {
  const select = row.querySelector("select")!;
  select.value = select.querySelectorAll("option").find(option => option.textContent === label)!.value;
  select.fire("input");
  select.fire("change");
}

describe.skipIf(!hasSqlite)("C25 from the file dialog through the media library", () => {
  let db: ReturnType<typeof createDb>;
  let dialog: MiniNode;
  beforeAll(() => {
    registerDynamicLanes([foundation, l1, l2, l6]);
    const page = miniDocument(renderSectionStudio({
      public_id: "pictures", section_name: "Pictures", status: "active", activity: "", vertical: "",
      headline_text: "", subheadline_text: null, continue_mode: "button", address_validation_enabled: false,
      content: { components: [] },
    }, { status: "ok", publishable: true, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0 },
    "", false, 0, false, [], { sectionPublicId: "pictures", quoteId: 42, live: false }));
    dialog = page.getElementById("lg-media-picker")!;
  });
  beforeEach(() => { db = createDb(); });
  afterEach(() => db.close());
  function library() {
    return db.prepare("SELECT filename, storage_key, width, height, size_bytes FROM media ORDER BY id").all() as
      { filename: string; storage_key: string; width: number; height: number; size_bytes: number }[];
  }
  function editor<T extends Part>(part: T, table = false, standaloneSource?: ReturnType<typeof grid>) {
    const env = makeEnv(db, false), initial = structuredClone(part);
    const section = mintPublicId("section");
    db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (42, ?, 'Ages', 'quote_funnel', '[]')")
      .run(mintPublicId("quote"));
    // The source is on another screen. A later question must never enter the picker.
    const later = { ...grid(), question_id: "later", question_key: "later", internal_field: "later" };
    [grid(), part, later].forEach((node, i) => {
      db.prepare("INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json) VALUES (?, ?, ?, 'quote_funnel', 'life', 'Ages', ?)")
        .run(10 + i, i === 1 ? section : mintPublicId("section"), "Screen " + i, JSON.stringify({ components: [node] }));
      db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (42, ?, ?)").run(10 + i, i);
    });
    const source = inspectorWidgets().find(widget => widget.id === "ai-pictures")!.source;
    if (source.kind !== "script") throw new Error("Missing pictures widget");
    const control = CATALOGUE.find(entry => entry.id === "part-picture")!.controls.find(control => control.id === tableId)!;
    const quote = standaloneSource ? null : 42;
    const document = miniDocument('<main data-insp-entry="part-picture">' + renderControl(control, binding) + '</main>' +
      '<input data-frame-pick-quote value="' + (quote ?? "") + '"><input id="lg-imageblock-media" value="old/portrait">');
    const picker = document.root.appendChild(dialog.cloneNode(true)), slot = document.querySelector("main [data-insp-widget-slot]")!;
    const ctx = { owner: "part", controlId: tableId, quoteId: quote, live: false };
    const state = load(initial, { live: false }), widget = vi.fn();
    const onInput = vi.fn((id: string) => touch(state, id)), afterModelChange = vi.fn(), onpick = vi.fn();
    const components = standaloneSource ? [{ type: "CardPanel", children: [standaloneSource] }, part, later] : [part];
    const studio = { state: () => ({ public_id: section, content: { components } }), selected: () => part,
      afterModelChange, on: vi.fn() };
    const inspector = { widget, onInput, studio };
    const requests: string[] = [], replies: { status: number; filename: string; body: { error?: string } }[] = [];
    const fetch = async (url: string, init: RequestInit) => {
      requests.push(url);
      const reply = await admin.request(url, init, env);
      if (url.endsWith("/upload")) {
        const form = init.body as FormData;
        expect([...form.keys()]).toEqual(["file"]);
        const body = await reply.clone().json() as { error?: string };
        replies.push({ status: reply.status, filename: (form.get("file") as File).name, body });
      }
      return reply;
    };
    const api = runInNewContext([
      source.script, studioCode("  function clearChildren(", "\n  function "),
      studioCode("  function trimStr(", "\n  function "), studioCode("  function findChoice(", "  function selectedChoiceKey("),
      studioCode("  var mediaPickTarget = null;", "  // --- §5.4 Move to funnel layout"),
      studioCode("  // Media picker chrome.", "  // §6.1.3 keyboard:"),
      "Object.assign(inspectorApi.studio, { openMediaPicker, applyMediaPick })",
    ].join("\n"), { document, window: { __LG_INSPECTOR__: inspector }, inspectorApi: inspector, FormData, fetch, crypto, TextEncoder,
      findRef: (id: string) => id === part.question_id && { node: part }, afterModelChange, renderChoiceEditor: vi.fn() });
    const client = widget.mock.calls[0]![1];
    if (table) {
      slot.innerHTML = source.html();
      client.mount(slot, ctx);
      client.populate(part, slot, ctx);
      for (const type of ["change", "input"]) slot.parentNode!.addEventListener(type, () => onInput(tableId));
    }
    const input = document.getElementById("lg-imageblock-media")!;
    function open() {
      api.openMediaPicker(part.type === "ImageCardAnswerGrid"
        ? { qid: part.question_id, value: { index: 0, value: values[0] } } : { input, onpick });
      button(picker, "Upload and library").click();
    }
    function save() {
      return collect(state, { [tableId]: binding }, () => undefined, (_id, scratch) => client.collect(scratch, slot, ctx));
    }
    function scratch() {
      const draft = structuredClone(initial);
      client.collect(draft, slot, ctx);
      return draft;
    }
    return { initial, part, slot, picker, input, onInput, afterModelChange, onpick, requests, replies, open, save, scratch };
  }
  function checkBatch(replies: { status: number; filename: string; body: { error?: string } }[]) {
    expect(replies.map(r => [r.filename, r.status])).toEqual(shuffled.map(name => [name, name === refused ? 400 : 201]));
    expect(replies[1]!.body.error).toBe("File too large. Maximum size is 10MB.");
    const stored = library();
    expect(stored.map(row => row.filename).sort()).toEqual([...names].sort());
    for (const row of stored) expect(row).toMatchObject({ width: 1, height: 1, size_bytes: png.length });
    return (name: string) => stored.find(row => row.filename === name)!.storage_key;
  }

  it("adds all files from Upload to the library, reports each reply, refreshes once and waits for an explicit pick", async () => {
    const ui = editor(picture());
    ui.open();
    button(ui.picker, "Library").click();
    await vi.waitFor(() => expect(ui.picker.querySelector("#lg-media-picker-status")!.textContent).toBe("No pictures in the library."));
    choose(ui.picker, "Upload", selection());
    await vi.waitFor(() => expect(ui.picker.querySelectorAll("[data-media-pick]")).toHaveLength(4));
    const key = checkBatch(ui.replies);
    const lines = ui.picker.querySelectorAll("[data-library-uploads] li").map(el => el.textContent);
    expect(lines).toHaveLength(5);
    ui.replies.forEach((reply, i) => {
      expect(lines[i]).toContain(reply.filename);
      if (reply.status === 201) expect(lines[i]).toMatch(/uploaded/i);
      else expect(lines[i]).toContain(reply.body.error!);
    });
    expect(ui.requests.filter(url => url === "/api/admin/media")).toHaveLength(2);
    expect(ui.part).toEqual(ui.initial);
    expect(ui.onpick).not.toHaveBeenCalled();
    expect(ui.input.value).toBe("old/portrait");
    ui.picker.querySelector('[data-media-pick="' + key(names[1]!) + '"]')!.click();
    expect(ui.input.value).toBe(key(names[1]!));
    expect(ui.onpick).toHaveBeenCalledOnce();
  });

  it("accepts a drop on an ordinary picture box and takes a single uploaded file into it", async () => {
    const part = picture();
    Reflect.deleteProperty(part.props, "dyn");
    const ui = editor(part);
    ui.open();
    const drop = ui.picker.querySelector("[data-library-drop]");
    expect(drop).toBeTruthy();
    expect(drop!.fire("dragover").defaultPrevented).toBe(true);
    drop!.fire("drop", Object.assign({ defaultPrevented: false }, { dataTransfer: { files: [file(names[0]!)] } }));
    await vi.waitFor(() => expect(ui.picker.querySelectorAll("[data-media-pick]")).toHaveLength(1));
    expect(ui.replies.map(r => r.status)).toEqual([201]);
    const [stored] = library();
    expect(Object.keys(ui.replies[0]!.body)).toEqual(["item", "url"]);
    expect(ui.replies[0]!.body).toMatchObject({ item: stored, url: "/media/" + stored!.storage_key });
    expect(ui.requests.filter(url => url === "/api/admin/media")).toHaveLength(1);
    ui.picker.querySelector("#lg-media-picker-close")!.click();
    // R7-194, S0-0076: one picture is taken into the setting the window was opened from; left unpicked, Save stored nothing.
    expect(ui.onpick).toHaveBeenCalledTimes(1);
    expect(ui.input.value).toBe(stored!.storage_key);
  });

  it.each(["Choose pictures…", "Upload"])("matches the four catalogue filenames on Picture answers from %s", async trigger => {
    const ui = editor(grid());
    ui.open();
    choose(ui.picker, trigger, selection());
    await vi.waitFor(() => expect(button(ui.picker, "Use these").disabled).toBe(false));
    checkBatch(ui.replies);
    const rows = reviewed(ui.picker);
    expect(rows.map(match)).toEqual([labels[2], "Unmatched", labels[0], labels[3], labels[1]]);
    const refusal = trigger === "Upload" ? ui.picker.querySelectorAll("[data-library-uploads] li")[1] : rows[1];
    expect(refusal!.textContent).toContain(ui.replies[1]!.body.error!);
    expect(ui.part).toEqual(ui.initial);
  });

  it("uses the referenced question on another screen and writes only the reviewed per-answer rows", async () => {
    const ui = editor(picture(), true);
    await vi.waitFor(() => expect(button(ui.slot, "Choose pictures…").disabled).toBe(false));
    choose(ui.slot, "Choose pictures…", selection());
    await vi.waitFor(() => expect(button(ui.slot, "Use these").disabled).toBe(false));
    const key = checkBatch(ui.replies);
    const rows = reviewed(ui.slot);
    expect(rows.map(match)).toEqual([labels[2], "Unmatched", labels[0], labels[3], labels[1]]);
    expect(rows[1]!.textContent).toContain(ui.replies[1]!.body.error!);
    changeMatch(rows[0]!, labels[0]!);
    expect(ui.onInput).not.toHaveBeenCalled();
    expect(ui.save()).toEqual({ record: ui.initial, paths: [], changed: false });
    button(ui.slot, "Use these").click();
    const saved = ui.save();
    expect(saved.paths).toEqual([path]);
    const expectedRows = labels.map((alt, i) => ({
      answer: "answer:age", value: values[i], media: key(names[[2, 1, 0, 3][i]!]!), alt,
    }));
    const record = saved.record as ReturnType<typeof picture>;
    const stored = record.props.dyn.picture.per_answer;
    expect(stored).toHaveLength(5);
    expect(stored).toEqual(expect.arrayContaining([keptRow, ...expectedRows]));
    expect(validatePicture(record.props.dyn.picture, new Set(["answer:age"]))).toEqual([]);
    expect(saved.record).toEqual(picture(stored));
    expect(ui.onInput).toHaveBeenCalledExactlyOnceWith(tableId);
  });

  it("can start with no saved mapping, excludes later questions, and discards a cancelled review", async () => {
    const part = picture();
    Reflect.deleteProperty(part.props.dyn.picture, "per_answer");
    const ui = editor(part, true);
    const question = ui.slot.querySelector('select[aria-label="Question"]');
    expect(question).toBeTruthy();
    await vi.waitFor(() => expect(question!.querySelectorAll("option").map(o => o.value)).toContain("answer:age"));
    expect(question!.querySelectorAll("option").map(o => o.value)).not.toContain("answer:later");
    question!.value = "answer:age";
    question!.fire("change");
    choose(ui.slot, "Choose pictures…", names.map(file));
    await vi.waitFor(() => expect(button(ui.slot, "Use these").disabled).toBe(false));
    changeMatch(reviewed(ui.slot)[0]!, labels[3]!);
    button(ui.slot, "Cancel").click();
    expect(reviewed(ui.slot)).toHaveLength(0);
    expect(library()).toHaveLength(4);
    expect(ui.onInput).not.toHaveBeenCalled();
    expect(ui.part).toEqual(ui.initial);
    expect(JSON.stringify(ui.scratch())).toBe(JSON.stringify(ui.initial));
    expect(ui.save()).toEqual({ record: ui.initial, paths: [], changed: false });
  });

  it("reopens a standalone Picture's saved question id in the shared picker and collects only its matched file", async () => {
    const question = { ...grid(), question_id: "age range/1" };
    const alias = "answer:" + answerRefNames({ question_id: question.question_id })[0];
    const part = picture([{ ...keptRow, answer: alias }]);
    const ui = editor(part, true, question);
    ui.open();
    await vi.waitFor(() => expect(button(ui.picker, "Choose pictures…").disabled).toBe(false));
    const available = ui.picker.querySelector('select[aria-label="Question"]')!;
    expect(available.value).toBe(alias);
    expect(available.querySelectorAll("option").some(o => o.value === "answer:later")).toBe(false);
    choose(ui.picker, "Choose pictures…", [file("unrelated.jpg")]);
    await vi.waitFor(() => expect(button(ui.picker, "Use these").disabled).toBe(false));
    expect(match(reviewed(ui.picker)[0]!)).toBe(labels[0]);
    expect(ui.scratch()).toEqual(ui.initial);
    button(ui.picker, "Use these").click();
    const expected = picture([...ui.initial.props.dyn.picture.per_answer, {
      answer: alias, value: values[0]!, media: library()[0]!.storage_key, alt: labels[0]!,
    }]);
    expect(part).toEqual(expected);
    expect(ui.save()).toEqual({ record: expected, paths: [path], changed: true });
    expect(ui.input.value).toBe("old/portrait");
  });
});
