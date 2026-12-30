// The saved Home owner and Walk 32 reward_preference nodes from production snapshot 3.
import { studioEvents } from "./helpers/mini-dom";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { addSite, createDb, hasSqlite, makeEnv } from "./helpers/x06-ai-kit";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

// Shared machine under load: the real-editor harness needs more than the 5 s default.
vi.setConfig({ testTimeout: 120_000 });

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));

type Answer = { label: string; value: string; analytics_id: string; icon?: string; imageMediaId?: string; image_alt?: string };
type Part = { type: string; internal_field: string; required: boolean; answer_type: string; question_id: string; choices: Answer[]; props?: {
  label?: string; default?: string; defaultValue?: string; dyn?: {
    answer_media?: { place: string; size: string };
    choice_look?: { label?: string; phone_cols?: number };
    answer_order?: { order?: string; keep_special_last?: boolean };
  }
}; design_overrides?: { columns: number } };
const choice: Part = {
  internal_field: "field_mrrx441d_188p", required: true, choices: [
    { label: "Yes", value: "Yes", analytics_id: "Yes", icon: "home" },
    { label: "No", value: "No", analytics_id: "No", icon: "receipt" },
  ], answer_type: "enum", type: "IconCardAnswerGrid", question_id: "q_mrrx441d_188p",
};
const picture: Part = {
  internal_field: "rewardPreference", required: true, choices: [
    { label: "Starbucks", value: "starbucks", analytics_id: "starbucks", icon: "★", imageMediaId: "2026/12/07/339c063b-56f4-4770-bd07-d6581d857a1f.png", image_alt: "Starbucks" },
    { label: "Amazon", value: "amazon", analytics_id: "amazon", icon: "★", imageMediaId: "2026/12/07/c10e7c84-0368-40d0-b525-402628187fee.png", image_alt: "Amazon" },
    { label: "Nike", value: "nike", analytics_id: "nike", icon: "★", imageMediaId: "2026/12/07/8f0668fe-8192-4223-a6ad-c042bc865e6b.png", image_alt: "Nike" },
    { label: "Surprise me!", value: "surprise", analytics_id: "surprise", icon: "★", imageMediaId: "2026/12/07/1a19c15d-f3d6-44e8-a25e-dcced85f45e5.png", image_alt: "Surprise" },
  ], answer_type: "enum", type: "ImageCardAnswerGrid", question_id: "q_mxdwv906_cht0",
  props: { label: "Reward preference", dyn: { answer_media: { place: "right", size: "m" }, choice_look: { label: "hidden" } } },
  design_overrides: { columns: 1 },
};
const fields = {
  default: { id: "content/pre-picked-answer", owns: ["props.defaultValue", "props.default"] },
  "keep-special": { id: "content/keep-only-this-answer-answers-and-other-last-when-shuffled", owns: ["props.dyn.answer_order.keep_special_last"] },
  "question-label": { id: "style/question-label-on-the-page", owns: ["props.dyn.choice_look"] },
  alt: { id: "content/picture-description-for-screen-readers", owns: ["choices.$row.image_alt"] },
  set: { id: "content/create-with-ai-a-matching-set/btns-8", owns: ["choices"] },
};

function ui(part: Part, use: keyof typeof fields, fetch: (url: string, init?: RequestInit) => Promise<Response> = vi.fn(), row?: number) {
  const id = (part.type === "ImageCardAnswerGrid" ? "part-picture-answers/" : "part-choice/") + fields[use].id;
  const def = inspectorWidgets().find(w => w.id === (use === "set" ? "r6-p01-2" : "r6-p01"));
  expect(def?.source.kind).toBe("script");
  if (def?.source.kind !== "script") throw new Error("Missing answer widget");
  const document = miniDocument('<div data-ai-image-available="true"></div><div data-insp-control="' + id + '"><div data-insp-widget-slot="' + def.id + '"></div></div>');
  const slot = document.querySelector("[data-insp-widget-slot]")!;
  slot.innerHTML = def.source.html();
  const state = load(part, { live: false });
  const onInput = vi.fn(() => touch(state, id));
  const widget = vi.fn();
  const api = { widget, onInput, studio: { ...studioEvents, selected: () => part, state: () => ({ public_id: "saved-section" }) } };
  runInNewContext(def.source.script, { document, window: { __LG_INSPECTOR__: api }, fetch, crypto, URLSearchParams });
  const client = widget.mock.calls[0]![1];
  const ctx = { owner: "part", live: false, config: { use }, controlId: id, quoteId: null, row };
  client.mount(slot, ctx);
  client.populate(part, slot, ctx);
  slot.addEventListener("input", onInput);
  slot.addEventListener("change", onInput);
  function saved() {
    return collect(state, { [id]: { kind: "widget", widget: def!.id, covers: [id], owns: fields[use].owns, row } },
      () => { throw new Error("Unexpected scalar"); }, (_widget, scratch) => client.collect(scratch, slot, ctx));
  }
  function field(selector: string): MiniNode {
    const input = slot.querySelector(selector);
    if (!input) throw new Error("Missing " + selector);
    return input;
  }
  function button(label: string) {
    const el = slot.querySelectorAll("button").find(b => b.textContent === label);
    if (!el) throw new Error("Missing button " + label);
    return el;
  }
  return { field, button, slot, saved, client, ctx, onInput };
}

function check(node: Part) {
  ensureDynamicRegistered();
  return validateSectionContent({ components: [node] }).errors;
}

it.each([choice, picture])("reads absent, legacy and canonical pre-picks for $type and changes only its declared keys", seed => {
  const part = structuredClone(seed), first = part.choices[0]!.value, next = part.choices[1]!.value;
  const empty = ui(part, "default");
  expect(empty.field("select").value).toBe("");
  expect(empty.saved()).toEqual({ changed: false, paths: [], record: part });
  part.props = { ...part.props, default: first };
  const editor = ui(part, "default"), select = editor.field("select");
  expect(select.value).toBe(first);
  expect(select.querySelectorAll("option").map(el => el.textContent)).toEqual(["None", ...part.choices.map(c => c.label)]);
  expect(editor.saved()).toEqual({ changed: false, paths: [], record: part });
  select.value = next; select.fire("change");
  const expected = structuredClone(part); delete expected.props!.default; expected.props!.defaultValue = next;
  expect(editor.saved().record).toEqual(expected);
  expect(check(expected)).toEqual([]);
  expect(check({ ...expected, props: { ...expected.props, defaultValue: "absent-answer" } }).length).toBeGreaterThan(0);
  expect(ui(expected, "default").field("select").value).toBe(next);
});

it.each([choice, picture])("keeps special answers last by default and preserves the sibling order on $type", seed => {
  const part = structuredClone(seed);
  const editor = ui(part, "keep-special"), toggle = editor.field("[type=checkbox]");
  expect(toggle.checked).toBe(true);
  expect(editor.saved()).toEqual({ changed: false, paths: [], record: part });
  toggle.checked = false; toggle.fire("change");
  const expected = structuredClone(part);
  expected.props = { ...part.props, dyn: { ...part.props?.dyn, answer_order: { keep_special_last: false } } };
  expect(editor.saved().record).toEqual(expected);
  expect(check(expected)).toEqual([]);
  expected.props!.dyn!.answer_order!.order = "shuffled";
  const reload = ui(expected, "keep-special");
  expect(reload.field("[type=checkbox]").checked).toBe(false);
  reload.field("[type=checkbox]").checked = true; reload.field("[type=checkbox]").fire("change");
  expect((reload.saved().record as Part).props?.dyn?.answer_order).toEqual({ order: "shuffled", keep_special_last: true });
  const bad = structuredClone(expected);
  Object.assign(bad.props!.dyn!.answer_order!, { keep_special_last: "false" });
  expect(check(bad).length).toBeGreaterThan(0);
});

it.each([choice, picture])("releases only the question label override on $type", seed => {
  const part = structuredClone(seed);
  part.props = { ...part.props, dyn: { ...part.props?.dyn, choice_look: { label: "hidden" } } };
  const editor = ui(part, "question-label");
  expect(editor.button("Hide").getAttribute("aria-pressed")).toBe("true");
  expect(editor.saved()).toEqual({ changed: false, paths: [], record: part });
  editor.button("Show above the answers").click();
  const expected = structuredClone(part); delete expected.props!.dyn!.choice_look;
  // C-31 item 4 (X1/X9): a removal also drops the props.dyn it leaves empty (never saved as {}); props itself stays.
  if (!Object.keys(expected.props!.dyn!).length) delete expected.props!.dyn;
  expect(editor.saved().record).toEqual(expected);
  expect(check(expected)).toEqual([]);
  part.props.dyn!.choice_look!.phone_cols = 2;
  const second = ui(part, "question-label");
  second.button("Show above the answers").click();
  expect((second.saved().record as Part).props?.dyn?.choice_look).toEqual({ phone_cols: 2 });
  const bad = structuredClone(part); bad.props!.dyn!.choice_look!.label = "none";
  expect(check(bad).length).toBeGreaterThan(0);
});

it("changes only the selected picture description and preserves a simultaneous sibling edit", () => {
  const part = structuredClone(picture);
  const editor = ui(part, "alt", undefined, 1);
  const input = editor.field('input[type="text"]');
  expect(input.value).toBe("Amazon");
  expect(editor.saved()).toEqual({ changed: false, paths: [], record: part });
  input.value = "Amazon gift card"; input.fire("input");
  const expected = structuredClone(part);
  expected.choices[1]!.image_alt = "Amazon gift card";
  expect(editor.saved()).toEqual({ changed: true, paths: ["choices.1.image_alt"], record: expected });
  const later = structuredClone(part); later.choices[2]!.label = "Renamed alongside this edit";
  editor.client.collect(later, editor.slot, editor.ctx);
  expect(later.choices.map(c => c.image_alt)).toEqual(expected.choices.map(c => c.image_alt));
  expect(later.choices[2]!.label).toBe("Renamed alongside this edit");
  expect(check(expected)).toEqual([]);
  const bad = structuredClone(expected); delete bad.choices[1]!.image_alt;
  expect(check(bad).some(e => e.path.endsWith("choices[1].image_alt") || e.path.endsWith("choices.1.image_alt"))).toBe(true);
});

it("returns to the stored legacy pre-pick without rewriting its shape after a temporary change", () => {
  const part = structuredClone(picture);
  part.props!.default = "nike";
  const editor = ui(part, "default"), input = editor.field("select");
  input.value = "starbucks"; input.fire("change");
  input.value = "nike"; input.fire("change");
  expect(editor.saved()).toEqual({ record: part, changed: false, paths: [] });
});

it("uses the normal inspector on a whole picture part and records each switched answer by its own alt path", async () => {
  const { inspectorClientScript } = await import("../src/admin/leadgen/inspector/engine");
  const { renderControl } = await import("../src/admin/leadgen/inspector/render");
  const { part: spec } = await import("../src/admin/leadgen/inspector/spec/questions/part-picture-answers");
  const { CATALOGUE } = await import("../src/admin/leadgen/inspector/catalogue.generated");
  const node = structuredClone(picture), expected = structuredClone(node);
  const entry = "part-picture-answers", id = entry + "/" + fields.alt.id;
  const control = CATALOGUE.find(e => e.id === entry)!.controls.find(c => c.id === id)!;
  const bootstrap = { bindings: { [id]: spec.bindings[id] }, typeMap: { ImageCardAnswerGrid: entry } };
  const document = miniDocument('<div data-insp-root><section data-insp-entry="' + entry + '">' +
    renderControl(control, spec.bindings[id]) + '</section></div><script id="lg-inspector-bootstrap">' + JSON.stringify(bootstrap) + '</script>');
  const api = runInNewContext(inspectorClientScript() + '\nwindow.__LG_INSPECTOR__', { document, window: { addEventListener() {} }, URLSearchParams });
  api.studio = { ...studioEvents, selected: () => node };
  api.select(node);
  const field = document.querySelector('[data-insp-control="' + id + '"]')!;
  const choiceSelect = field.querySelector("select")!, input = field.querySelector('input[type="text"]')!;
  expect(input.value).toBe("Starbucks");
  expect(api.collect(node)).toEqual({ record: node, changed: false });
  input.value = "Starbucks card"; input.fire("input");
  choiceSelect.value = "3"; choiceSelect.fire("change");
  expect(input.value).toBe("Surprise");
  input.value = "Wrapped reward"; input.fire("input");
  expected.choices[0]!.image_alt = "Starbucks card"; expected.choices[3]!.image_alt = "Wrapped reward";
  expect(api.collect(node)).toEqual({ record: expected, changed: true });
  expect(api.changes().map((change: { path: string }) => change.path).sort()).toEqual(["choices.0.image_alt", "choices.3.image_alt"]);
});

it.skipIf(!hasSqlite)("previews, generates, redoes and reviews a matching set through the real local admin API", async () => {
  const db = createDb(), part = structuredClone(picture), env = makeEnv(db);
  const png = "iVBORw0KGgoAAAANSUhEUgAAAIAAAADACAAAAADpDTR7AAAAeUlEQVR4nO3OIQEAAAACIJ973RkWWEB6FgEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQGBd2BmjaLC8eW60QAAAABJRU5ErkJggg==";
  const provider = vi.spyOn(globalThis, "fetch").mockImplementation(async input => {
    expect(String(input)).toBe("https://api.openai.com/v1/images/generations");
    return Response.json({ data: [{ b64_json: png }] });
  });
  try {
    addSite(db, "walk", "Walk", "finance");
    const preset = String(db.prepare("INSERT INTO prompt_presets (slug, name, category, prompt_template) VALUES ('reward-portrait', 'Reward portrait', 'image', 'Use a studio photograph for {{variant}}.')").run().lastInsertRowid);
    const local = vi.fn(async (url: string, init?: RequestInit) => {
      if (!url.startsWith("/api/admin/")) throw new Error("Unexpected URL " + url);
      return admin.request(url, init, env);
    });
    const baseline = db.prepare("SELECT total_changes() AS writes").get();
    const editor = ui(part, "set", local);
    expect(editor.saved()).toEqual({ changed: false, paths: [], record: part });
    expect(db.prepare("SELECT total_changes() AS writes").get()).toEqual(baseline);
    const describe = editor.field("[data-set-description]");
    describe.value = "Four gift cards"; describe.fire("input");
    await vi.waitFor(() => expect(editor.field("[data-set-style]").querySelector('option[value="' + preset + '"]')).toBeTruthy());
    editor.field("[data-set-style]").value = preset;
    editor.field("[data-set-variation]").value = "brand";
    editor.button("3 : 4").click(); editor.button("Remove (cut-out)").click();
    editor.button("Make the set").click();
    await vi.waitFor(() => expect(editor.button("Use all").disabled).toBe(false));
    expect(provider).toHaveBeenCalledTimes(4);
    const receipts = db.prepare("SELECT request_json FROM ai_generations WHERE target_type = 'leadgen_ai_set' ORDER BY rowid").all() as { request_json: string }[];
    expect(receipts.map(item => JSON.parse(item.request_json).set.variant)).toEqual(part.choices.map(c => "brand: " + c.label));
    for (const receipt of receipts) expect(JSON.parse(receipt.request_json)).toMatchObject({ shape: "tall_3_4", background: "remove", preset_id: Number(preset), set: { description: "Four gift cards" } });
    expect(editor.saved().record).toEqual(part);
    editor.button("Redo one").click();
    await vi.waitFor(() => expect(provider).toHaveBeenCalledTimes(5));
    await vi.waitFor(() => expect(editor.button("Use all").disabled).toBe(false));
    editor.button("Use all").click();
    const rows = db.prepare("SELECT storage_key FROM media WHERE ai_generation_id IS NOT NULL ORDER BY id").all() as { storage_key: string }[];
    const expected = structuredClone(part);
    expected.choices.forEach((c, i) => c.imageMediaId = rows[i === 0 ? 4 : i]!.storage_key);
    expect(editor.saved().record).toEqual(expected);
    const reload = ui(expected, "set", local);
    await vi.waitFor(() => expect(reload.field("[data-set-style]").value).toBe(preset));
    expect(reload.field("[data-set-description]").value).toBe("Four gift cards");
    expect(reload.field("[data-set-variation]").value).toBe("brand");
    expect(reload.button("Remove (cut-out)").getAttribute("aria-pressed")).toBe("true");
    expect(provider).toHaveBeenCalledTimes(5);
  } finally { provider.mockRestore(); db.close(); }
});

it("restores matching generation settings only for the media actually saved on the picture answers", async () => {
  const part = structuredClone(picture);
  part.choices[0]!.imageMediaId = "ai/admin/walk/gen-a1.png";
  const fetch = vi.fn(async (url: string) => {
    if (url.startsWith("/api/admin/ai/presets?")) return Response.json({ items: [{ id: 7, name: "Pencil" }], pagination: { total_pages: 1 } });
    if (url === "/api/admin/sites") return Response.json({ resource: [{ id: "walk", name: "Walk" }] });
    if (url === "/api/admin/ai-generations/gen-a1") return Response.json({ ai_generation: { target_type: "leadgen_ai_set", site_id: "walk",
      parsed_json: JSON.stringify({ storage_key: part.choices[0]!.imageMediaId }),
      request_json: JSON.stringify({ shape: "4_3", background: "remove", set: { id: "test-set", index: 0, description: "Gift cards", variant: "brand: Starbucks", preset_id: 7 } }) } });
    throw new Error("Unexpected fetch " + url);
  });
  const editor = ui(part, "set", fetch);
  await vi.waitFor(() => expect(editor.field("[data-set-description]").value).toBe("Gift cards"));
  expect(editor.field("[data-set-variation]").value).toBe("brand");
  expect(editor.field("[data-set-style]").value).toBe("7");
  expect(editor.button("4 : 3").getAttribute("aria-pressed")).toBe("true");
  expect(editor.button("Remove (cut-out)").getAttribute("aria-pressed")).toBe("true");
  expect(editor.saved()).toEqual({ changed: false, paths: [], record: part });
});
