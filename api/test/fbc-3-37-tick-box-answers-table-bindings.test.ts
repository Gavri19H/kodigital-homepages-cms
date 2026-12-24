import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { QUESTION_TILES, spec } from "../src/admin/leadgen/inspector/spec/parts-questions";
import { part as tableSpec } from "../src/admin/leadgen/inspector/spec/questions/part-answers-table";
import { part as consentSpec } from "../src/admin/leadgen/inspector/spec/questions/part-tick-box";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { VALUE_ANCHOR_SUFFIX } from "../src/admin/leadgen/inspector/value-fields";
import * as widgets from "../src/admin/leadgen/inspector/widgets";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const consent = "part-tick-box";
const table = "part-answers-table";
const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const fixture = existsSync(liveCopy) ? liveCopy : new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
const sections: { id: number; public_id: string; content_json: string }[] = JSON.parse(readFileSync(fixture, "utf8"));
const section17 = sections.find(row => row.id === 17)!;
const context = { live: true, sectionPublicId: section17.public_id, quoteId: null };

function controlsOf(entryId: string) {
  function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
    return controls.flatMap(control => control.items ? leaves(control.items) : control.t === "note" ? [] : [control]);
  }
  return leaves(CATALOGUE.find(entry => entry.id === entryId)!.controls);
}

function idOf(entry: string, label: string) {
  const matches = controlsOf(entry).filter(control => control.label === label);
  expect(matches, label).toHaveLength(1);
  return matches[0]!.id;
}

// X7 / ruling C-30 ("+ Value" beside every visitor text box): a part whose panel has no value store draws one hidden
// "Values from answers" store row (data-insp-values-anchor) after its Content rows; every catalogue row stays in order.
// WI-03 (S0, REQUESTS rows 1524 and 1537): the two switches that mark the canvas are developer tools. The catalogue keeps
// them, the developer page draws them (tools/p07/checks/WI-03.cjs), and no panel does.
const DEVELOPER_ONLY = ["saved-values-on-the-preview", "which-offer-each-answer-reaches"].map(name => `${table}/style/show-${name}-editor-only`);
function withValueStore(entry: string, all: readonly string[]): string[] {
  expect(all.filter(id => DEVELOPER_ONLY.includes(id))).toHaveLength(entry === table ? 2 : 0);
  const ids = all.filter(id => !DEVELOPER_ONLY.includes(id));
  const split = ids.findIndex(id => !id.startsWith(entry + "/content/"));
  return [...ids.slice(0, split), entry + VALUE_ANCHOR_SUFFIX, ...ids.slice(split)];
}
function expectHiddenValueStore(rows: readonly MiniNode[], entry: string): void {
  const stores = rows.filter(row => row.hasAttribute("data-insp-values-anchor"));
  expect(stores.map(row => row.getAttribute("data-insp-control"))).toEqual([entry + VALUE_ANCHOR_SUFFIX]);
  expect(stores[0]!.hidden).toBe(true);
  expect(stores[0]!.querySelector('[data-insp-widget-slot="values"]')).not.toBeNull();
}

function unexpected(id: string): never { throw new Error(`Read untouched control ${id}`); }

// 37: B5: the approved setting content/question-label (S0, REQUESTS.csv lines 2794 and 4075)
it.each([[consent, 37], [table, 30]] as const)("draws and accounts for every %s control exactly once", (entry, count) => {
  const ids = engine.allControlsOf([entry]);
  const controls = controlsOf(entry);
  expect(ids).toHaveLength(count);
  expect(controls.map(control => control.id)).toEqual(ids);
  const bindings = Object.entries(spec.bindings).filter(([id]) => id.startsWith(entry + "/"));
  const claims = bindings.flatMap(([id, binding]) => {
    if (binding.kind !== "widget") return [id];
    expect(widgets.inspectorWidgets().some(widget => widget.id === binding.widget), id).toBe(true);
    expect(new Set(binding.covers).size, id).toBe(binding.covers.length);
    return [id, ...binding.covers.filter(covered => covered !== id)];
  });
  const pending = spec.pending.filter(id => id.startsWith(entry + "/"));
  expect([...claims, ...pending].sort()).toEqual([...ids].sort());
  const reasons = Object.entries(spec.pendingReasons ?? {}).filter(([id]) => id.startsWith(entry + "/"));
  expect(reasons.map(([id]) => id).sort()).toEqual([...pending].sort());
  for (const [id, reason] of reasons) expect(reason, id).toMatch(/^NEEDS: \S/);
  for (const [id, shared] of Object.entries(engine.std(entry))) expect(spec.bindings[id], id).toEqual(shared);

  const document = miniDocument(engine.renderInspectorV2(context, { entries: [entry] }));
  const rows = document.querySelectorAll("[data-insp-control]");
  // Every control once; inspector-engine-render checks their order.
  expect(rows.map(row => row.getAttribute("data-insp-control")).sort()).toEqual(withValueStore(entry, ids).sort());
  expectHiddenValueStore(rows, entry);
  expect(rows.filter(row => row.hasAttribute("data-insp-pending")).map(row => row.getAttribute("data-insp-control"))).toEqual(pending);
  for (const control of controls) {
    const binding = spec.bindings[control.id];
    if (binding?.kind !== "scalar") continue;
    if (!binding.key.startsWith("existing:")) {
      expect(ALL_KEYS.find(key => key.id === binding.key)).toMatchObject({ record: binding.owner, path: binding.path });
    }
    if (!control.options) continue;
    const labels = binding.valueMap?.map(item => item.option) ?? [];
    expect(new Set(labels).size, control.id).toBe(labels.length);
    const mapped = new Set(labels);
    if (binding.absentOption !== undefined) mapped.add(binding.absentOption);
    expect([...mapped].sort(), control.id).toEqual(control.options.map(item => item.label).sort());
  }
});

it("checks the consent and destination keys against the real registry and uses section ownership for offer maps", () => {
  const paths = {
    "K5a-08": "props.dyn.answer_motion.picked",
    "K5a-09": "props.dyn.answer_motion.ticked", "K5a-10": "props.dyn.answer_motion.wrong",
    "K5a-11": "props.dyn.after_answer.go_to", "K5a-12": "props.dyn.after_answer.then",
    "K5a-20": "props.dyn.after_answer.message_valid", "K5a-23": "props.dyn.tick_box.look",
    "K6a-01": "props.dyn.spacing.space_above_below",
  };
  for (const [id, path] of Object.entries(paths)) {
    expect(ALL_KEYS.find(key => key.id === id), id).toMatchObject({ record: "part", path });
  }
  const entries = [[consentSpec, idOf(consent, "Where the answer goes")], [tableSpec, idOf(table, "Where each answer goes")]] as const;
  for (const [part, id] of entries) {
    expect(spec.bindings[id]).toEqual(part.bindings[id]);
    expect(spec.pendingReasons?.[id]).toBe(part.pendingReasons[id]);
  }
  const registry = vi.spyOn(widgets, "WIDGET_IDS", "get");
  try {
    for (const [part, id] of entries) {
      registry.mockReturnValue([]);
      expect(part.bindings[id]).toBeUndefined();
      expect(part.pendingReasons[id]).toBe("NEEDS: L3-39 integrator registration of offer-map");
      registry.mockReturnValue(["offer-map"]);
      expect(part.bindings[id]).toMatchObject({ widget: "offer-map", owner: "section", owns: ["answer_maps"] });
      expect(part.pendingReasons[id]).toBeUndefined();
    }
  } finally {
    registry.mockRestore();
  }
});

type Studio = {
  select(id: string): void;
  insert(type: string, pos: { where: "end" }, children?: readonly string[], props?: Record<string, unknown>): LeadgenComponentNode;
  section(): { content_json: string };
};

function openStudio(content: LeadgenSectionContent, entries: string[]) {
  const view: StudioSectionView = {
    public_id: section17.public_id, section_name: "Consent and answers", status: "active", activity: "quote_funnel",
    vertical: "finance", headline_text: "Choose", subheadline_text: null, continue_mode: "button",
    address_validation_enabled: false, content,
  };
  const render = engine.renderInspectorV2;
  const limited = vi.spyOn(engine, "renderInspectorV2").mockImplementation(ctx => render(ctx, { entries }));
  let html: string;
  try {
    html = renderSectionStudio(view, {
      status: "ok", publishable: true, required_fields_total: 0, required_mapped_total: 0, required_missing_total: 0,
    }, "", false, 0, false, [], context);
  } finally {
    limited.mockRestore();
  }
  const data = JSON.stringify(view).replace(/</g, "\\u003c");
  const document = miniDocument(`<html><body>${html}<script id="lg-section-data" type="application/json">${data}</script></body></html>`);
  // Run Studio's real selection, widget and save handlers up to the preview iframe's first paint.
  const firstPaint = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  expect(firstPaint).toBeGreaterThan(0);
  const studio: Studio = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, firstPaint) + `
    return { select: selectComponent, insert: inspectorApi.studio.insert, section: collectSection }; }());`, {
    document, URL, URLSearchParams, setTimeout: vi.fn(), clearTimeout: vi.fn(),
    fetch: async () => Response.json({}),
    window: { location: { search: "?inspector=2", href: "https://studio.test/?inspector=2" }, addEventListener() {} },
  });
  return { document, studio };
}

it("opens a consent tile from Studio defaults and edits one scalar without rewriting consent or linked words", () => {
  const { studio } = openStudio({ components: [] }, [consent]);
  const tile = QUESTION_TILES.find(item => item.entryId === consent)!;
  const node = studio.insert(tile.defaultType, { where: "end" }, tile.childTypes, tile.defaultProps);
  expect(engine.entryForNode(node)).toBe(consent);
  expect(node.props).toMatchObject({ dyn: { tick_box: { must_tick: true } } });
  expect(node.props?.defaultValue).toBeUndefined();
  expect(node.props?.default).toBeUndefined();
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const defaults = load(node, { live: false });
  expect(JSON.stringify(collect(defaults, spec.bindings, unexpected, unexpected).record)).toBe(JSON.stringify(node));
  const mustTick = idOf(consent, "Must be ticked to continue");
  touch(defaults, mustTick);
  const optional = collect(defaults, spec.bindings, id => id === mustTick ? false : unexpected(id), unexpected);
  expect(optional.paths).toEqual(["props.dyn.tick_box.must_tick"]);
  expect(optional.record).toMatchObject({ props: { dyn: { tick_box: { must_tick: false } } } });
  expect(validateSectionContent({ components: [optional.record] }).errors).toEqual([]);

  const terms = "Terms of Use";
  const part = { ...node, props: { ...node.props, yesLabel: terms,
    dyn: { tick_box: { must_tick: false, look: "switch" }, linked_words: { links: [{ url: "/terms", words: terms }] } },
  } };
  const locked = load(part, { live: true });
  const opened = collect(locked, spec.bindings, unexpected, unexpected);
  expect(opened).toEqual({ record: part, changed: false, paths: [] });
  expect(JSON.stringify(opened.record)).toBe(JSON.stringify(part));
  touch(locked, idOf(consent, "Name in reports"));
  touch(locked, idOf(consent, "Save the answer as"));
  expect(collect(locked, spec.bindings, unexpected, unexpected)).toEqual(opened);

  const state = load(part, { live: true });
  const label = idOf(consent, "Text next to the box");
  touch(state, label);
  const yesLabel = "I accept the " + terms;
  const edited = collect(state, spec.bindings, id => id === label ? yesLabel : unexpected(id), unexpected);
  expect(edited).toEqual({ changed: true, paths: ["props.yesLabel"], record: { ...part, props: { ...part.props, yesLabel } } });
  expect(validateSectionContent({ components: [edited.record] }).errors).toEqual([]);
});

function openChoiceTable(content: LeadgenSectionContent, node: LeadgenComponentNode) {
  const { document, studio } = openStudio(content, ["part-choice", table]);
  const panel = document.querySelector(`[data-insp-entry="${table}"]`)!;
  // These DOM operations on the real Studio elements are absent from the in-memory test DOM.
  Object.assign(panel, { insertBefore(child: MiniNode, before: MiniNode) {
    child.parentNode?.removeChild(child);
    panel.childNodes.splice(panel.childNodes.indexOf(before), 0, child);
    child.parentNode = panel;
    return child;
  } });
  const list = document.querySelector("[data-inspector-choices]")!;
  Object.assign(list, { contains(child: MiniNode) { return list === child || list.all().includes(child); } });
  const lockRow = panel.querySelector(`[data-insp-control="${idOf(table, "Saved value, name in reports and saved-as name")}"]`)!;
  Object.assign(lockRow, { replaceChild(next: MiniNode, previous: MiniNode) {
    const index = lockRow.childNodes.indexOf(previous);
    lockRow.removeChild(previous);
    lockRow.childNodes.splice(index, 0, next);
    next.parentNode = lockRow;
    return previous;
  } });

  studio.select(node.question_id);
  document.querySelector(`a[data-insp-view="${table}"]`)!.click();
  expect(panel.hidden).toBe(false);
  return { panel, studio, lockRow };
}

it("keeps the live W0 section 17 byte-identical on open, locks both identifiers, and saves one selected row's title", () => {
  const content: LeadgenSectionContent = JSON.parse(section17.content_json);
  const node = content.components.find(part => part.type === "ButtonAnswerGroup")!;
  const { panel, studio, lockRow } = openChoiceTable(content, node);
  const rows = panel.querySelectorAll('[data-insp-widget-slot="answers-table"] [data-choice-row]');
  expect(rows).toHaveLength(node.choices!.length);
  for (const [index, row] of rows.entries()) {
    for (const key of ["value", "analytics_id"] as const) {
      const cell = row.querySelector(`[data-choice-cell="${key}"]`)!;
      const input = cell.querySelector(`[data-choice-field="${key}"]`)!;
      expect(input.value).toBe(node.choices![index]![key]);
      expect(input.disabled).toBe(true);
      expect(cell.querySelector("[data-insp-lock] button")!.textContent).toBe("Unlock…");
    }
  }
  const index = 1;
  rows[index]!.querySelector('[data-choice-field="label"]')!.click();
  expect(lockRow.querySelectorAll("button").filter(button => button.textContent === "Unlock…")).toHaveLength(2);
  expect(studio.section().content_json).toBe(section17.content_json);
  const title = panel.querySelector(`[data-insp-control="${idOf(table, "Title")}"] [data-insp-input]`)!;
  expect(title.disabled).toBe(false);
  const newTitle = "Food services";
  title.value = newTitle;
  title.fire("input");
  node.choices![index]!.title = newTitle;
  const saved = studio.section().content_json;
  expect(saved).toBe(JSON.stringify(content));
  expect(validateSectionContent(JSON.parse(saved)).errors).toEqual([]);
});

it("edits second-unit labels and after-answer messages by saved value without rewriting the other answers", () => {
  const content: LeadgenSectionContent = JSON.parse(section17.content_json);
  const node = content.components.find(part => part.type === "ButtonAnswerGroup")!;
  const first = String(node.choices![0]!.value);
  const second = String(node.choices![1]!.value);
  const labels = { [first]: "Existing alternative", [second]: "Another label" };
  const messages = { [first]: { text: "First message" }, [second]: { text: "Second message" } };
  node.props = { ...node.props, dyn: { choice_units: { pair: "kg_lbs", start: "a", labels },
    after_answer: { then: "message_stay", messages } } };
  const { panel, studio } = openChoiceTable(content, node);
  const label = panel.querySelector(`[data-insp-widget-slot="units"] [data-l2="units-answer"][data-value="${second}"]`)!;
  const message = panel.querySelector(`[data-insp-control="${idOf(table, "Message after this answer")}"] [data-l2="after-message"][data-value="${second}"]`)!;
  expect(label.value).toBe(labels[second]);
  expect(message.value).toBe(messages[second]!.text);
  expect(studio.section().content_json).toBe(JSON.stringify(content));
  labels[second] = "New alternative";
  label.value = labels[second];
  label.fire("input");
  expect(studio.section().content_json).toBe(JSON.stringify(content));
  messages[second] = { text: "New message" };
  message.value = messages[second].text;
  message.fire("input");
  const saved = studio.section().content_json;
  expect(saved).toBe(JSON.stringify(content));
  expect(validateSectionContent(JSON.parse(saved)).errors).toEqual([]);
});
