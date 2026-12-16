import { Script } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { LeadgenSectionAnswerMapApi } from "../src/admin/leadgen/db-types";
import * as catalogue from "../src/admin/leadgen/inspector/catalogue.generated";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { Binding, ScalarBinding } from "../src/admin/leadgen/inspector/types";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env } from "./helpers/x06-a2-sqlite";

const entry = catalogue.CATALOGUE.find(item => item.id === "part-yes-no")!;
const corners = entry.id + "/style/corners";
const preselected = entry.id + "/content/pre-picked-answer";
const yesLabel = entry.id + "/content/yes-label";
const reportName = entry.id + "/action/name-in-reports";
const raw = entry.id + "/content/advanced/raw-part-data";
const owns = ["props", "layout", "conditional"];
const warning = "Editing raw data warns first and checks it before saving.";

type Part = { type: string; question_id: string; [key: string]: unknown };
type AnswerMap = Pick<LeadgenSectionAnswerMapApi, "question_id" | "offer_payload_field_path">;
type Inspector = {
  select(node: Part): void;
  populate(entryId: string, node: Part): void;
  collect(node: Part): { record: Part; changed: boolean };
  onInput(id: string): void;
};

function part(overrides: Partial<Part> = {}): Part {
  return { type: "TwoButtonYesNo", question_id: "q_insured", question_key: "coverage_answer",
    internal_field: "insured", answer_type: "boolean", ...overrides };
}

function scalar(path: string, options: Partial<ScalarBinding> = {}): ScalarBinding {
  return { kind: "scalar", owner: "part", key: "existing:" + path, path, ...options };
}

const lockedName = scalar("question_key", { lock: { when: "live", fields: ["question_key"] } });
const advanced: Binding = { kind: "widget", widget: "advanced", covers: [raw], owns };
const cornerBinding = scalar("design_overrides.corners", { absentOption: "Funnel default", valueMap: [
  { option: "Square", stored: "square" }, { option: "Rounded", stored: "rounded" }, { option: "Pill", stored: "pill" },
] });

afterEach(() => { vi.restoreAllMocks(); });

// A real catalogue entry, renderer, embedded binder and widget table. Supply
// the entry's bindings here so this lane can run alongside the binding lanes.
function page(bindings: Record<string, Binding>, {
  live = false, sectionId = "lgs_example", maps = [], fetchUsage = async () => {
    throw new Error("Unexpected usage request");
  },
}: { live?: boolean; sectionId?: string; maps?: AnswerMap[]; fetchUsage?: (url: string) => Promise<Response> } = {}) {
  vi.spyOn(catalogue, "CATALOGUE", "get").mockReturnValue([entry]);
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ lane: "1", entries: [entry.id], bindings, pending: [] }]);
  vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([{ TwoButtonYesNo: entry.id }]);
  const document = miniDocument(renderInspectorV2({ sectionPublicId: sectionId, quoteId: null, live }));
  const confirm = vi.fn((_message: string) => false);
  const fetch = vi.fn(fetchUsage);
  let selected: Part;
  const window = { confirm } as { confirm: typeof confirm; __LG_INSPECTOR__: Inspector };
  new Script(inspectorClientScript()).runInNewContext({ document, window, fetch, selectedNode: () => selected });
  const client = window.__LG_INSPECTOR__;
  Object.assign(client, { studio: {
    state: () => ({ public_id: sectionId, answer_maps: maps, content: { components: [selected] } }),
    selected: () => selected,
  } });
  const onInput = vi.spyOn(client, "onInput");
  const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  const button = (id: string, text: string) => field(id).querySelectorAll("button").find(el => el.textContent === text)!;
  return {
    client, field, button, confirm, fetch, onInput,
    select(node: Part) { selected = node; client.select(node); },
  };
}

describe("engine-wide widgets", () => {
  it("registers exactly one script widget per module with its exported ID, lane and owned paths", async () => {
    vi.resetModules();
    const { __resetDynamicRegistryForTests } = await import("../src/public/leadgen/dynamic/registry");
    const { inspectorWidgets } = await import("../src/admin/leadgen/inspector/adapter");
    __resetDynamicRegistryForTests();
    for (const [id, paths, load] of [
      ["custom-kept", [], () => import("../src/admin/leadgen/inspector/widgets/custom-kept")],
      ["lock", [], () => import("../src/admin/leadgen/inspector/widgets/lock")],
      ["advanced", owns, () => import("../src/admin/leadgen/inspector/widgets/advanced")],
    ] as const) {
      const before = inspectorWidgets().length;
      expect((await load()).WIDGET_ID).toBe(id);
      expect(inspectorWidgets().slice(before)).toEqual([{
        id, lane: "1", owns: paths, source: { kind: "script", html: expect.any(Function), script: expect.any(String) },
      }]);
    }
  });

  it("keeps the old corners on the real chips control until the operator picks a replacement", () => {
    const ui = page({ [corners]: cornerBinding });
    const legacy = { custom_px: 7 };
    const node = part({ design_overrides: { corners: legacy, border: "keep" } });
    const before = JSON.stringify(node);
    ui.select(node);
    ui.client.populate(entry.id, node);
    const chips = ui.field(corners);
    const selected = chips.querySelectorAll('[aria-pressed="true"]');
    expect(selected).toHaveLength(1);
    expect(selected[0]!.textContent).toBe("7 px");
    expect(chips.querySelectorAll("[data-exact-custom]")).toHaveLength(1);
    expect(selected[0]!.getAttribute("title")).toBe(JSON.stringify(legacy));
    expect(selected[0]!.disabled).toBe(true);
    selected[0]!.click();
    expect(ui.client.collect(node)).toEqual({ record: node, changed: false });
    expect(JSON.stringify(ui.client.collect(node).record)).toBe(before);
    ui.button(corners, "Square").click();
    expect(chips.textContent).not.toContain("Custom (kept)");
    expect(chips.querySelector("[data-insp-custom-kept]")).toBeNull();
    expect(ui.client.collect(node)).toEqual({
      record: { ...node, design_overrides: { corners: "square", border: "keep" } }, changed: true,
    });
    expect(JSON.stringify(node)).toBe(before);
  });

  it("shows a legacy select value as plain tooltip text and removes the option on a native change", () => {
    const ui = page({ [preselected]: scalar("props.defaultValue", {
      absentOption: "None", valueMap: [{ option: "Yes", stored: true }, { option: "No", stored: false }],
    }) });
    const legacy = 'Older "<b>choice</b>" & more';
    const node = part({ props: { defaultValue: legacy } });
    ui.select(node);
    const select = ui.field(preselected).querySelector("select")!;
    const kept = select.querySelector("option[disabled]")!;
    expect([select.value, kept.textContent, kept.getAttribute("title")]).toEqual([kept.value, "Custom (kept)", legacy]);
    expect(kept.children).toHaveLength(0);
    expect(ui.client.collect(node).changed).toBe(false);
    select.value = "No";
    select.fire("change");
    expect(select.querySelector("option[disabled]")).toBeNull();
    expect(ui.client.collect(node).record.props).toEqual({ defaultValue: false });
  });
});

async function placedSection() {
  const db = createDb();
  try {
    const bindings = env(db);
    const prefix = "/api/admin/leadgen/";
    async function write<T>(method: string, path: string, body: unknown): Promise<T> {
      const response = await admin.request(prefix + path, {
        method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      }, bindings);
      const text = await response.text();
      expect(response.status, text).toBe(method === "POST" ? 201 : 200);
      return JSON.parse(text) as T;
    }
    const section = await write<{ id: number; public_id: string }>("POST", "sections", {
      section_name: "Coverage", headline_text: "Have coverage?", activity: "quote_funnel", vertical: "life",
      content_json: { components: [part()] },
    });
    type Funnel = { variants: { public_id: string }[] };
    const quote = await write<{ public_id: string; funnels: Funnel[] }>("POST", "quotes", {
      quote_name: "Coverage quote", activity: "quote_funnel", verticals: ["life"],
    });
    const secondFunnel = await write<Funnel>("POST", "quotes/" + quote.public_id + "/funnels", { funnel_name: "Renewals" });
    for (const funnel of [quote.funnels[0]!, secondFunnel]) {
      await write("PUT", "variants/" + funnel.variants[0]!.public_id, {
        sections: [{ section_id: section.id }], rules: [{ rule_type: "eligibility", target_section_id: section.id }],
      });
    }
    const path = prefix + "sections/" + section.public_id + "/usage";
    const response = await admin.request(path, {}, bindings);
    expect(response.status).toBe(200);
    const { usage } = await response.clone().json() as {
      usage: { variants: { quote_public_id: string }[]; rules: { name: string }[] };
    };
    expect(usage.variants.map(v => v.quote_public_id)).toEqual([quote.public_id, quote.public_id]);
    expect(usage.rules).toHaveLength(2);
    return { sectionId: section.public_id, path, response, rules: usage.rules };
  } finally {
    db.close();
  }
}

describe("live locks", () => {
  it("confirms with matching maps, every real routing rule name and the live funnel count", async () => {
    const { sectionId, path, response, rules } = await placedSection();
    const node = part();
    const maps = [
      { question_id: node.question_id, offer_payload_field_path: "data.insured" },
      { question_id: "other", offer_payload_field_path: "data.postcode" },
      { question_id: node.question_id, offer_payload_field_path: "application.coverage" },
    ];
    const ui = page({ [reportName]: lockedName, [raw]: advanced }, {
      live: true, sectionId, maps, fetchUsage: async () => response.clone(),
    });
    ui.select(node);
    const name = ui.field(reportName).querySelector("input")!;
    const unlock = ui.button(reportName, "Unlock…");
    expect(unlock.getAttribute("type")).toBe("button");
    expect(name.disabled).toBe(true);
    unlock.click();
    // W0 review m6/m7: read the usage and choose Cancel or Unlock in the page.
    const dialog = () => ui.field(reportName).querySelector("dialog[open]");
    await vi.waitFor(() => expect(dialog()).not.toBeNull());
    expect(ui.fetch.mock.calls[0]![0]).toBe(path);
    const message = dialog()!.textContent;
    // contract C28, W0F-7: both placements belong to a quote without an enabled site link.
    for (const text of ["data.insured", "application.coverage", "Routing rules that send visitors to this section",
      ...rules.map(rule => rule.name), "Used in 0 live funnels."]) expect(message).toContain(text);
    expect(message).not.toContain("data.postcode");
    ui.button(reportName, "Cancel").click();
    expect(dialog()).toBeNull();
    expect(ui.field(reportName).textContent).toContain("Unlock cancelled");
    expect(name.disabled).toBe(true);
    expect(ui.onInput).not.toHaveBeenCalled();

    unlock.click();
    await vi.waitFor(() => expect(dialog()?.textContent).toBe(message));
    ui.button(reportName, "Unlock").click();
    expect(ui.onInput.mock.calls).toEqual([["unlock:question_key"]]);
    expect(ui.confirm).not.toHaveBeenCalled();
    expect(name.disabled).toBe(false);
    expect(ui.client.collect(node)).toEqual({ record: node, changed: false });

    // The raw editor recognises the same approval. Its own write set still
    // excludes the analytics label; the scalar changes it only on real input.
    ui.confirm.mockReturnValue(true);
    ui.button(raw, "Edit raw data…").click();
    const editor = ui.field(raw).querySelector("textarea")!;
    editor.value = JSON.stringify({ ...node, question_key: "different", props: { label: "Covered?" } });
    ui.button(raw, "Apply").click();
    expect(ui.client.collect(node).record).toEqual({ ...node, props: { label: "Covered?" } });
    name.value = "chosen_name";
    name.fire("input");
    expect(ui.client.collect(node).record).toEqual({ ...node, question_key: "chosen_name", props: { label: "Covered?" } });
    ui.select(part({ question_id: "next" }));
    expect(ui.field(reportName).querySelector("input")!.disabled).toBe(true);
  });

  it.each([
    ["failed request", async () => { throw new Error("unreachable"); }],
    ["unsuccessful HTTP response", async () => Response.json({}, { status: 403 })],
    // contract C28, W0F-7: keep the count valid when testing incomplete routing data.
    ["incomplete usage", async () => Response.json({ usage: { variants: [] }, live_funnels: 1 })],
    ["a rule without a name", async () => Response.json({ usage: { variants: [], rules: [{}] }, live_funnels: 1 })],
  ] as const)("keeps the field locked and offers a retry after %s", async (_name, fetchUsage) => {
    const ui = page({ [reportName]: lockedName }, { live: true, fetchUsage });
    const node = part();
    ui.select(node);
    const unlock = ui.button(reportName, "Unlock…");
    unlock.click();
    await vi.waitFor(() => expect(ui.field(reportName).textContent).toContain("Usage could not be loaded"));
    expect(unlock.disabled).toBe(false);
    expect(ui.field(reportName).querySelector("input")!.disabled).toBe(true);
    expect(ui.confirm).not.toHaveBeenCalled();
    expect(ui.onInput).not.toHaveBeenCalled();
    expect(ui.client.collect(node)).toEqual({ record: node, changed: false });
  });

  // R5-C (B2-4 walk 32): a part added since the last save could not be unlocked until the section was saved.
  it("offers the unlock confirmation for a part that is not in the saved section yet", async () => {
    const saved = { public_id: "lgs_example", content_json: { components: [part({ question_id: "q_older" })] } };
    const ui = page({ [reportName]: lockedName }, {
      live: true,
      fetchUsage: async url => url.endsWith("/usage")
        ? Response.json({ usage: { variants: [], rules: [] }, live_funnels: 1 })
        : Response.json(saved),
    });
    const node = part({ question_id: "q_new_unsaved" });
    ui.select(node);
    const name = ui.field(reportName).querySelector("input")!;
    expect(name.disabled).toBe(true);
    ui.button(reportName, "Unlock…").click();
    const dialog = () => ui.field(reportName).querySelector("dialog[open]");
    await vi.waitFor(() => expect(dialog()).not.toBeNull());
    expect(ui.field(reportName).textContent).not.toContain("Usage could not be loaded");
    expect(dialog()!.textContent).toContain("Used in 1 live funnel");
    ui.button(reportName, "Unlock").click();
    expect(ui.onInput.mock.calls).toEqual([["unlock:question_key"]]);
    expect(name.disabled).toBe(false);
  });

  it("discards an outstanding usage reply when another part is selected", async () => {
    let deliver!: (reply: Response) => void;
    const pending = new Promise<Response>(resolve => { deliver = resolve; });
    const ui = page({ [reportName]: lockedName }, { live: true, fetchUsage: () => pending });
    ui.confirm.mockReturnValue(true);
    ui.select(part());
    ui.button(reportName, "Unlock…").click();
    ui.select(part({ question_id: "q_next" }));
    // contract C28, W0F-7: the stale reply is otherwise complete.
    deliver(Response.json({ usage: { variants: [], rules: [] }, live_funnels: 1 }));
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(ui.confirm).not.toHaveBeenCalled();
    expect(ui.onInput).not.toHaveBeenCalled();
    expect(ui.field(reportName).querySelector("input")!.disabled).toBe(true);
  });
});

describe("Advanced raw part data", () => {
  it("shows formatted read-only text and requires the catalogue warning before opening the editor", () => {
    const ui = page({ [raw]: advanced });
    const node = part({ props: { label: "<strong>old & saved</strong>" } });
    ui.select(node);
    const field = ui.field(raw);
    const view = field.querySelector("pre")!;
    const editor = field.querySelector("textarea")!;
    expect(view.hidden).toBe(true);
    ui.button(raw, "View").click();
    expect(view.hidden).toBe(false);
    expect(view.textContent).toBe(JSON.stringify(node, null, 2));
    expect(view.children).toHaveLength(0);
    expect(ui.confirm).not.toHaveBeenCalled();
    ui.button(raw, "Edit raw data…").click();
    expect(ui.confirm).toHaveBeenCalledWith(warning);
    expect(editor.hidden).toBe(true);
    expect(editor.hasAttribute("readonly")).toBe(true);
    ui.confirm.mockReturnValue(true);
    ui.button(raw, "Edit raw data…").click();
    expect(editor.value).toBe(view.textContent);
    expect(editor.hidden).toBe(false);
    expect(editor.hasAttribute("readonly")).toBe(false);
    expect(ui.onInput).not.toHaveBeenCalled();
    expect(ui.client.collect(node)).toEqual({ record: node, changed: false });
  });

  it.each([
    ["invalid JSON", "{", "valid JSON"],
    ["null", "null", "JSON object"],
    ["an array", "[]", "JSON object"],
    ["part type", { type: "ContinueButton" }, "part type"],
    ["part ID", { question_id: "replacement" }, "part ID"],
    ["children", { children: [] }, "children"],
    ["live analytics label", { question_key: "replacement" }, "Unlock the analytics label"],
    ["live answer key", { internal_field: "replacement" }, "Unlock the internal field"],
  ] as const)("refuses a change to %s without applying any part of the draft", (_name, change, reason) => {
    const ui = page({ [raw]: advanced, [reportName]: lockedName }, { live: true });
    const node = part({ props: { label: "Original" } });
    const before = JSON.stringify(node);
    ui.select(node);
    ui.confirm.mockReturnValue(true);
    ui.button(raw, "Edit raw data…").click();
    const editor = ui.field(raw).querySelector("textarea")!;
    editor.value = typeof change === "string" ? change : JSON.stringify({ ...node, props: { label: "Draft" }, ...change });
    editor.fire("input");
    editor.fire("change");
    ui.button(raw, "Apply").click();
    expect(ui.field(raw).querySelector('[role="status"]')!.textContent).toContain(reason);
    expect(editor.hidden).toBe(false);
    expect(ui.onInput).not.toHaveBeenCalled();
    expect(ui.client.collect(node)).toEqual({ record: node, changed: false });
    expect(JSON.stringify(node)).toBe(before);
  });

  it("collects only applied, owned changes and preserves guided sibling edits through the real binder", () => {
    const ui = page({ [yesLabel]: scalar("props.yesLabel"), [raw]: advanced });
    const node = part({ props: { yesLabel: "Yes", helper: "Old" }, layout: { width: "s" },
      conditional: { groups: [] }, required: true });
    const before = JSON.stringify(node);
    ui.select(node);
    ui.confirm.mockReturnValue(true);
    ui.button(raw, "Edit raw data…").click();
    const editor = ui.field(raw).querySelector("textarea")!;
    const draft = JSON.parse(editor.value);
    draft.props.helper = "New";
    draft.layout.width = "m";
    delete draft.conditional;
    draft.required = false;
    draft.question_key = "unowned";
    editor.value = JSON.stringify(draft);
    editor.fire("input");
    expect(ui.client.collect(node)).toEqual({ record: node, changed: false });
    ui.button(raw, "Apply").click();
    expect(ui.onInput.mock.calls).toEqual([[raw]]);
    const label = ui.field(yesLabel).querySelector("input")!;
    label.value = "Covered";
    label.fire("change");
    const expected: Part = { ...node, props: { yesLabel: "Covered", helper: "New" }, layout: { width: "m" } };
    delete expected.conditional;
    expect(ui.client.collect(node)).toEqual({ record: expected, changed: true });
    expect(JSON.stringify(node)).toBe(before);
    ui.button(raw, "Edit raw data…").click();
    editor.value = "{";
    ui.button(raw, "Apply").click();
    expect(ui.client.collect(node).record).toEqual(expected);
    const next = part({ question_id: "q_next" });
    ui.select(next);
    expect(ui.field(raw).querySelector("textarea")!.hidden).toBe(true);
    expect(ui.client.collect(next)).toEqual({ record: next, changed: false });
    expect(node).toEqual(expected);
  });

  it.each(["reselect", "undo in raw"])("keeps a subsequent guided edit after %s on the same part", action => {
    const ui = page({ [yesLabel]: scalar("props.yesLabel"), [raw]: advanced });
    const node = part({ props: { yesLabel: "Yes" } });
    ui.select(node);
    ui.confirm.mockReturnValue(true);
    function editProperty(key: string, value: string) {
      ui.button(raw, "Edit raw data…").click();
      const editor = ui.field(raw).querySelector("textarea")!;
      const draft = JSON.parse(editor.value) as { props: Record<string, string> };
      draft.props[key] = value;
      editor.value = JSON.stringify(draft);
      ui.button(raw, "Apply").click();
    }
    editProperty("yesLabel", "From raw");
    expect(ui.client.collect(node).record.props).toEqual({ yesLabel: "From raw" });
    if (action === "reselect") ui.select(node);
    else editProperty("yesLabel", "Yes");
    const label = ui.field(yesLabel).querySelector("input")!;
    label.value = "From guided";
    label.fire("input");
    editProperty("helper", "New help");
    expect(ui.client.collect(node).record.props).toEqual({ yesLabel: "From guided", helper: "New help" });
  });
});
