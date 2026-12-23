import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-questions";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, studioCanvasDocument, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import type { LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const control = "part-answers-table/style/show-saved-values-on-the-preview-editor-only";
const chip = "[data-studio-saved-value]";
const design = getFunnelDesign();
const rows: { id: number; public_id: string; content_json: string }[] = JSON.parse(
  readFileSync(new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url), "utf8"),
);
const row = rows.find(section => section.id === 17)!; // A button group and a dropdown on the same saved section.
const contentOf = (id = row.id): LeadgenSectionContent => JSON.parse(rows.find(section => section.id === id)!.content_json);
const renderInspector = engine.renderInspectorV2;

function nextSibling(node: MiniNode) {
  const children = node.parentNode!.childNodes;
  return children[children.indexOf(node) + 1] ?? null;
}

beforeAll(() => {
  vi.spyOn(engine, "renderInspectorV2").mockImplementation(ctx =>
    renderInspector(ctx, { entries: ["part-choice", "part-answers-table"] }));
  // mini-dom has append/remove. Supply the two native sibling operations used by Studio and the widget.
  Object.defineProperties(MiniNode.prototype, {
    nextSibling: { configurable: true, get(this: MiniNode) { return this.parentNode ? nextSibling(this) : null; } },
    insertBefore: { configurable: true, value(this: MiniNode, child: MiniNode, before: MiniNode | null) {
      if (!before) return this.appendChild(child);
      child.parentNode?.removeChild(child);
      const at = this.childNodes.indexOf(before);
      if (at < 0) throw new Error("Reference node is not a child");
      child.parentNode = this;
      this.childNodes.splice(at, 0, child);
      return child;
    } },
  });
});
afterAll(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(MiniNode.prototype, "nextSibling");
  Reflect.deleteProperty(MiniNode.prototype, "insertBefore");
});

function storage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => { items.set(key, value); }),
  };
}

// Design: checklist D-10, S0 ruling on rows 1524 and 1537. The switch is a developer tool, so the Studio draws neither it nor its chips.
// Its place on the developer page is asserted in a real browser in dyn-r7-catalogue-editor.test.ts. Here the switch itself is run beside a Studio canvas.
function studio(content = contentOf(), localStorage = storage()) {
  const view: StudioSectionView = {
    public_id: row.public_id, section_name: "Answers", status: "active", activity: "Insurance", vertical: "Car",
    headline_text: "Choose an answer", subheadline_text: null, continue_mode: "button", address_validation_enabled: false, content,
  };
  const html = renderSectionStudio(view, {
    status: "ok", publishable: true, required_fields_total: 1, required_mapped_total: 1, required_missing_total: 0,
  }, "", false, 0, false, [], { live: true, sectionPublicId: row.public_id, quoteId: null });
  const document = miniDocument(html + '<script id="lg-section-data" type="application/json">' +
    JSON.stringify(view).replace(/</g, "\\u003c") + "</script>");
  const frame = document.getElementById("lg-studio-canvas-frame")!;
  // This srcdoc is the actual studioCanvasFrameSrcdoc emitted for the section above.
  const surface = miniDocument(frame.getAttribute("srcdoc")!);
  Object.assign(frame, { contentDocument: surface });
  const region = surface.getElementById("lg-studio-canvas-render")!;
  // Several Studio scripts observe the canvas region (the saved-value chips, slice P02's multi-select unit switch):
  // observers.get(node) runs every callback observing that node, as a mutation would.
  const observers = new Map<MiniNode, () => void>();
  const watching = new Map<MiniNode, Set<() => void>>();
  class MutationObserver {
    constructor(private callback: () => void) {}
    observe(node: MiniNode, options: { childList?: boolean }) {
      if (!options.childList) return;
      const set = watching.get(node) ?? new Set<() => void>();
      set.add(this.callback);
      watching.set(node, set);
      observers.set(node, () => { for (const cb of [...set]) cb(); });
    }
    disconnect() {
      for (const [node, set] of watching) {
        set.delete(this.callback);
        if (!set.size) { watching.delete(node); observers.delete(node); }
      }
    }
  }
  // Boot the served Studio island up to its first preview request, including the actual save serializer.
  const firstPaint = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  if (firstPaint < 0) throw new Error("Missing Studio first paint");
  const island: { collectSection(): { content_json: string }; openAnswers(id: string): void; changes(): unknown[] } =
    runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, firstPaint) + `
      return { collectSection: collectSection, changes: inspectorApi.changes, openAnswers: function (id) {
        selectComponent(id);
        inspectorApi.openView('part-answers-table', selectedNode());
      } };
    }());`, { document, MutationObserver, URLSearchParams, setTimeout: vi.fn(), clearTimeout: vi.fn(),
      window: { localStorage, location: { search: "?inspector=2" }, addEventListener() {} },
    });
  expect(document.querySelectorAll('input[role="switch"]').filter(input => /saved values/.test(input.getAttribute("aria-label") ?? ""))).toEqual([]);
  expect(region.querySelectorAll(chip)).toEqual([]);
  expect(region.querySelectorAll("option[label]")).toEqual([]);
  const { source } = inspectorWidgets().find(widget => widget.id === "saved-values")!;
  if (source.kind !== "script") throw new Error("The switch has no script");
  const home = document.createElement("div");
  home.setAttribute("data-insp-widget-slot", "saved-values");
  home.innerHTML = source.html();
  frame.parentNode!.appendChild(home);
  runInNewContext("(function () {" + source.script + "\n}());", { document, MutationObserver,
    window: { localStorage, __LG_INSPECTOR__: { widget() {} } } });
  const toggle = home.querySelector('input[role="switch"]')!;
  function show(on: boolean) {
    toggle.checked = on;
    toggle.fire("input");
    toggle.fire("change");
  }
  function repaint(next: LeadgenSectionContent) {
    region.innerHTML = studioCanvasDocument(next, design, view);
    observers.get(region)!();
  }
  return { document, frame, surface, region, observers, island, toggle, show, repaint };
}

it("shows one literal saved value beside each differing answer in every painted part", () => {
  const content = contentOf();
  const answers = content.components.find(node => node.type === "ButtonAnswerGroup")!.choices!;
  Object.assign(answers[0]!, { label: "Under 30", value: "18_29" });
  answers[1]!.value = answers[1]!.label;
  answers[2]!.value = "A<&>B";
  const ui = studio(content);
  expect(ui.toggle.checked).toBe(true);
  expect(ui.toggle.getAttribute("aria-label")).toBe("Show saved values on the preview (editor only)");
  const storedChoices = content.components.flatMap(node => node.choices ?? []);
  const painted = ui.region.querySelectorAll("[data-lg-choice]");
  expect(painted.map(el => el.getAttribute("data-lg-choice"))).toEqual(storedChoices.map(c => String(c.value)));
  for (const [i, el] of painted.entries()) {
    const { label, value } = storedChoices[i]!;
    const next = nextSibling(el);
    if (value === label) {
      expect(next?.hasAttribute("data-studio-saved-value")).not.toBe(true);
    } else {
      expect(next?.textContent).toBe("saved: " + value);
      expect(next?.children).toHaveLength(0);
      if (el.tagName === "OPTION") expect(el.getAttribute("label")).toBe(label + " (saved: " + value + ")");
    }
  }
  expect(ui.region.querySelectorAll(chip)).toHaveLength(storedChoices.filter(c => c.value !== c.label).length);
  expect(ui.document.querySelector(chip)).toBeNull();
});

it("shows the saved values in the Other menu and leaves its opener and placeholder alone", () => {
  const content = contentOf(12);
  const part = content.components.find(node => node.type === "ButtonAnswerGroup")!;
  const choices = contentOf(15).components.find(node => node.type === "DropdownQuestion")!.choices!.slice(0, 2);
  part.props = { ...part.props, other: { enabled: true, label: "Other", choices } };
  const ui = studio(content);
  const select = ui.region.querySelector("[data-lg-other-panel]")!;
  expect(select.querySelectorAll(chip).map(el => el.textContent)).toEqual(choices.map(c => "saved: " + c.value));
  expect(select.querySelector("option")!.getAttribute("label")).toBeNull();
  expect(nextSibling(ui.region.querySelector("[data-lg-other-trigger]")!)?.hasAttribute("data-studio-saved-value")).toBe(false);
  ui.show(false);
  expect(select.querySelectorAll("option[label]")).toHaveLength(0);
  expect(select.querySelectorAll("option[data-lg-choice]").map(el => el.value)).toEqual(choices.map(c => c.value));
});

it("reapplies chips to a repaint once, ignores decoration text and tracks a replacement frame", () => {
  const ui = studio();
  const content = contentOf(40);
  const card = content.components.find(node => node.type === "MultiChoiceCardGroup")!.choices![1]!;
  card.title = String(card.value);
  card.subtitle = "Additional detail";
  ui.repaint(content);
  const expected = ["saved: security camera", "saved: glass break sensors", "saved: doorbell_cameras"];
  expect(ui.region.querySelectorAll(chip).map(el => el.textContent)).toEqual(expected);
  ui.observers.get(ui.region)!();
  expect(ui.region.querySelectorAll(chip).map(el => el.textContent)).toEqual(expected);
  ui.show(false);
  ui.repaint(content);
  expect(ui.region.querySelectorAll(chip)).toHaveLength(0);
  ui.show(true);
  const fresh = miniDocument(ui.frame.getAttribute("srcdoc")!);
  Object.assign(ui.frame, { contentDocument: fresh });
  ui.frame.fire("load");
  expect(ui.observers.has(ui.region)).toBe(false);
  expect(fresh.querySelectorAll(chip)).toHaveLength(fresh.querySelectorAll("[data-lg-choice]").length);
});

it("remembers the switch across Studio openings and still works when browser storage is unavailable", () => {
  const prefs = storage();
  const first = studio(contentOf(), prefs);
  expect(prefs.setItem).not.toHaveBeenCalled();
  first.show(false);
  const reopened = studio(contentOf(), prefs);
  expect(reopened.toggle.checked).toBe(false);
  expect(reopened.region.querySelectorAll(chip)).toHaveLength(0);
  reopened.show(true);
  expect(studio(contentOf(), prefs).toggle.checked).toBe(true);
  const denied = () => { throw new Error("Storage unavailable"); };
  const localOnly = studio(contentOf(), { getItem: denied, setItem: vi.fn(denied) });
  expect(localOnly.toggle.checked).toBe(true);
  localOnly.show(false);
  expect(localOnly.region.querySelectorAll(chip)).toHaveLength(0);
});

it("keeps the real save body, content_json and visitor HTML byte-identical with the switch on or off", () => {
  expect(spec.bindings[control]).toEqual({ kind: "widget", widget: "saved-values", covers: [control], owns: [] });
  expect(spec.pending).not.toContain(control);
  const content = contentOf();
  const visitor = renderSectionComponents(content.components, design);
  const ui = studio(content);
  ui.island.openAnswers(content.components.find(node => node.type === "ButtonAnswerGroup")!.question_id);
  expect(ui.document.querySelector('[data-insp-entry="part-answers-table"]')!.hidden).toBe(false);
  const on = ui.island.collectSection();
  expect(on.content_json).toBe(row.content_json);
  expect(ui.region.querySelectorAll(chip).length).toBeGreaterThan(0);
  ui.show(false);
  expect(ui.region.querySelectorAll(chip)).toHaveLength(0);
  expect(ui.region.querySelectorAll("option[label]")).toHaveLength(0);
  const off = ui.island.collectSection();
  expect(JSON.stringify(off)).toBe(JSON.stringify(on));
  ui.show(true);
  expect(JSON.stringify(ui.island.collectSection())).toBe(JSON.stringify(on));
  expect(ui.island.changes()).toEqual([]);
  const name = ui.document.getElementById("lg-section-name")!;
  name.value = "Edited section name";
  name.fire("input");
  const edited = ui.island.collectSection();
  expect(edited).toMatchObject({ section_name: "Edited section name", content_json: row.content_json });
  ui.show(false);
  expect(JSON.stringify(ui.island.collectSection())).toBe(JSON.stringify(edited));
  for (const body of [on, off]) {
    const saved: LeadgenSectionContent = JSON.parse(body.content_json);
    expect(renderSectionComponents(saved.components, design)).toBe(visitor);
  }
  expect(visitor).not.toContain("saved: ");
  expect(visitor).not.toContain("data-studio-saved-value");
});
