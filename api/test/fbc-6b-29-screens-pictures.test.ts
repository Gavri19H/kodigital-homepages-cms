import { runInNewContext } from "node:vm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { miniDocument } from "./helpers/mini-dom";

const entry = CATALOGUE.find(item => item.id === "fn-ai-pictures");
if (!entry) throw new Error("Missing fn-ai-pictures catalogue entry");
const controls = entry.controls.filter(control => control.t !== "note");
const spec = SPEC_FILES.find(file => file.entries.includes(entry.id))!;
const widget = inspectorWidgets().find(item => item.id === "ai-pictures");
if (widget?.source.kind !== "script") throw new Error("Missing ai-pictures script widget");
const source = widget.source;

describe("Pictures: Create with AI", () => {
  const document = miniDocument(`
    <div data-choice-row><input></div>
    <input data-frame-pick-site value="picture-site">
    <div id="lg-media-picker" data-insp-widget-slot="ai-pictures" data-ai-image-available="true">${source.html()}</div>
  `);
  const root = document.getElementById("lg-media-picker")!;
  const part = {
    type: "ImageCardAnswerGrid", question_id: "age",
    choices: ["18–29", "30–39", "40–49", "50+"].map((label, i) => ({
      label, value: String(i), analytics_id: "answer-" + i, imageMediaId: "saved/" + i,
    })),
  };
  const saved = structuredClone(part);
  const register = vi.fn(), onInput = vi.fn();
  const ctx = { owner: "part", row: 0, live: true };

  beforeAll(async () => {
    runInNewContext(source.script, {
      document,
      window: { __LG_INSPECTOR__: { widget: register, onInput, studio: { selected: () => part, openMediaPicker: vi.fn() } } },
      mediaPickTarget: { input: document.querySelector("[data-choice-row] input") },
      mediaSrc: (key: string) => "/media/" + key,
      fetch(url: string, init?: RequestInit) {
        if (url.startsWith("/api/admin/ai/presets?")) {
          return Response.json({ items: [{ id: 1, name: "Photo (preset)" }], pagination: { total_pages: 1 } });
        }
        if (url !== "/api/admin/ai/image") throw new Error("Unexpected widget request " + url);
        const body = JSON.parse(String(init?.body));
        const quota = { used: 0, limit: 50 };
        if (body.estimate) return Response.json({ estimate: { pictures: body.count, quota } });
        return Response.json({ storage_key: "test/" + body.set.index, set: body.set, quota });
      },
    });
    const client = register.mock.calls[0]![1];
    client.populate(part, root, ctx);
    const prompt = document.getElementById("lg-media-ai-prompt")!;
    const create = document.getElementById("lg-media-ai-generate")!;
    prompt.value = "A portrait in studio light";
    prompt.fire("input");
    await vi.waitFor(() => expect(create.disabled).toBe(false));
    create.click();
    await vi.waitFor(() => expect(root.querySelector("[data-ai-use-all]")!.disabled).toBe(false));
  });

  it("accounts for all 16 catalogue IDs once with the registered widget's owned paths", () => {
    const ids = controls.map(control => control.id);
    expect(ids).toHaveLength(16);
    expect(spec).toMatchObject({ lane: "6b", entries: [entry.id] });
    const bindings = Object.entries(spec.bindings);
    expect(bindings).toHaveLength(1);
    const [anchor, binding] = bindings[0]!;
    if (binding.kind !== "widget") throw new Error(`Expected a widget binding for ${anchor}`);
    expect(binding.covers).toContain(anchor);
    expect(binding.widget).toBe(widget.id);
    expect(binding.owns).toEqual(widget.owns);
    expect([...binding.covers, ...spec.pending].sort()).toEqual(ids.sort());

    // Only the three crop controls, library search and library list can await L6b-31.
    const mayBePending = controls.filter(control => control.tab === "Size and crop" ||
      (control.tab === "Upload and library" && (control.t === "text" || control.t === "list"))).map(control => control.id);
    expect(spec.pending.filter(id => !mayBePending.includes(id))).toEqual([]);
    expect(spec.pendingReasons ?? {}).toEqual(Object.fromEntries(
      spec.pending.map(id => [id, "widget control not built yet (lane 6b widget task)"]),
    ));
  });

  it("keeps the saved answer values and pictures when the reviewed set has not been applied", () => {
    const scratch = structuredClone(saved);
    register.mock.calls[0]![1].collect(scratch, root, ctx);
    expect(part).toEqual(saved);
    expect(scratch).toEqual(saved);
    expect(onInput).not.toHaveBeenCalled();
  });

  it.each(controls)("matches the binding for $id to its catalogue tab", control => {
    const tab = root.querySelectorAll('[role="tab"]').find(el => el.textContent.trim() === control.tab);
    if (!tab) throw new Error(`Missing tab for ${control.id}`);
    tab.click();
    const panel = root.querySelector(`[role="tabpanel"][id="${tab.getAttribute("aria-controls")}"]`);
    if (!panel) throw new Error(`Missing tab panel for ${control.tab}`);
    expect(panel.hidden).toBe(false);
    const bound = !spec.pending.includes(control.id);

    if (control.label) {
      // A Library action button and the Library list have distinct catalogue controls.
      const labels = panel.all().filter(el => !el.closest("button, [hidden]")).flatMap(el => [
        el.getAttribute("aria-label"),
        ...el.childNodes.filter(node => node.nodeType === 3).map(node => node.textContent.trim()),
      ]);
      expect(labels.includes(control.label), control.label).toBe(bound);
    }
    if (control.t === "btns") {
      expect(control.options?.length).toBeGreaterThan(0);
      const buttons = panel.querySelectorAll("button").filter(el => !el.closest("[hidden]")).map(el => el.textContent.trim());
      for (const { label } of control.options!) expect(buttons.includes(label), label).toBe(bound);
    }
  });
});
