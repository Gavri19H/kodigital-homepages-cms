import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { registerL1StudioGroups } from "../src/admin/leadgen/dynamic/l1/studio-vars";
import { studioDynClient } from "../src/admin/leadgen/dynamic/studio-slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { ScalarBinding, WidgetBinding } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import type { LeadgenComponentNode as Part } from "../src/public/leadgen/components/content-schema";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const headline = "part-headline";
const yesNo = "part-yes-no";
const text = headline + "/content/headline";
const yes = yesNo + "/content/yes-label";
const icons = yesNo + "/content/icon-for-yes-icon-for-no";
const requiredMessage = yesNo + "/action/if-it-is-not-answered-say";
const catalogue = [
  { group: "Answers", items: [{ id: "answer:age", label: "Age", valueType: "number" }] },
  { group: "Calculations", items: [{ id: "calc:estimate", label: "Estimate", valueType: "number" }] },
  { group: "Timers", items: [{ id: "timer:offer", label: "Offer timer", valueType: "number" }] },
];
const settle = () => new Promise<void>(resolve => setImmediate(resolve));

interface Client {
  populate(entry: string, part: Part | null): void;
  collect(part: Part): { changed: boolean; record: Part };
  changes(): { path: string; control: string }[];
  textFields(): MiniNode[];
}

function copyParts() {
  const rows: { id: number; content_json: string; headline_text: string }[] = JSON.parse(readFileSync(copy, "utf8"));
  const row = rows.find(section => section.id === 7)!;
  const parts: Part[] = JSON.parse(row.content_json).components;
  const heading = parts.find(part => part.type === "QuestionHeadline")!;
  expect(heading.bind).toBe("section_headline");
  // The capture stores the words in the section column. Studio's subtree
  // duplication turns a bound child into a part with its own props.text.
  const detach = SECTION_STUDIO_SCRIPT.match(/  function regenerateIds\(node\) \{[\s\S]*?\n  \}/)![0];
  runInNewContext(detach + "\nregenerateIds(heading);", {
    heading, stripInputFor: () => ({ value: row.headline_text }), newQuestionId: () => "q_headline_copy",
  });
  return { heading, words: row.headline_text, choice: parts.find(part => part.type === "TwoButtonYesNo")! };
}

function scalar(path: string): ScalarBinding {
  return { kind: "scalar", owner: "part", path, key: "existing:" + path };
}

function values(control: string): WidgetBinding {
  // Use the shipped dyn-group adapter while the lane-3 values definition is a stub.
  const def = inspectorWidgets().find(widget => widget.id === "values")!;
  return { kind: "widget", widget: def.source.kind === "dyn-group" ? "values" : "dyn-group",
    config: { groupKey: "vars" }, covers: [control], owns: ["props.dyn.vars"] };
}

function afterEnd(this: MiniNode, position: string, sibling: MiniNode) {
  expect(position).toBe("afterend");
  const parent = this.parentNode!;
  parent.childNodes.splice(parent.childNodes.indexOf(this) + 1, 0, sibling);
  sibling.parentNode = parent;
}

function page() {
  const entries = [headline, yesNo];
  const headlineValues = headline + "/content/values-from-answers/btns-1";
  const choiceValues = yesNo + "/content/values-from-answers";
  // Wave A supplies the pending scalar and widget bindings in memory.
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ lane: "10", entries, pending: [], bindings: {
    [text]: scalar("props.text"), [yes]: scalar("props.yesLabel"), [icons]: scalar("props.yesIcon"),
    [requiredMessage]: scalar("props.error_text"),
    [headlineValues]: values(headlineValues), [choiceValues]: values(choiceValues),
  } }]);
  const panel = renderInspectorV2({ live: true, sectionPublicId: null, quoteId: 17 }, { entries });
  const document = miniDocument(`<body data-lg-quote-id="17"><div data-insp-legacy hidden>
    <aside id="lg-studio-inspector"><input type="text" data-inspector-field="label"></aside>
    </div>${panel}</body>`);
  const create = document.createElement;
  document.createElement = tag => {
    const el = Object.assign(create(tag), { insertAdjacentElement: afterEnd });
    if (tag === "dialog") Object.assign(el, {
      showModal: () => el.setAttribute("open", ""), close: () => el.removeAttribute("open"),
    });
    return el;
  };
  for (const field of document.querySelectorAll("input, textarea")) {
    Object.assign(field, {
      type: field.getAttribute("type") ?? "text", insertAdjacentElement: afterEnd,
      getClientRects: () => field.closest("[hidden]") ? [] : [field.getBoundingClientRect()],
      selectionStart: 0, selectionEnd: 0,
      setRangeText(token: string, start: number, end: number) {
        field.value = field.value.slice(0, start) + token + field.value.slice(end);
      },
      dispatchEvent(event: Event) {
        expect(event.bubbles).toBe(true);
        field.fire(event.type);
      },
    });
  }
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: Client };
  const observers = new Map<MiniNode, () => void>();
  class MutationObserver {
    constructor(private callback: () => void) {}
    observe(root: MiniNode) { observers.set(root, this.callback); }
  }
  const fetch = async () => Response.json({ groups: catalogue });
  // Studio boots the registered group (including VAR_PICKER_SCRIPT) before the engine; ?inspector=2 serves the
  // full editor's group scripts (ui-section-studio.ts studioDynClient(!!inspector), slots.ts v2Script).
  runInNewContext(studioDynClient(true)!.script + "\n" + inspectorClientScript(), {
    document, window, fetch, Event, state: {}, MutationObserver,
  });
  const control = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  const input = (id: string) => control(id).querySelector("[data-insp-input]")!;
  const buttons = (id: string) => control(id).querySelectorAll("[data-dyn-var-target]");
  const visibilityChanged = () => observers.get(document.querySelector("[data-insp-root]")!)?.();
  return { document, client: window.__LG_INSPECTOR__, input, buttons, visibilityChanged };
}

describe.skipIf(!existsSync(copy) && process.env.REQUIRE_LIVE_COPY !== "1")("part value picker in inspector 2", () => {
  beforeAll(registerL1StudioGroups);
  afterEach(() => { vi.restoreAllMocks(); });

  it("offers {+} beside the live-copy headline without dirtying the part", async () => {
    const { heading, words } = copyParts();
    const original = JSON.stringify(heading);
    const ui = page();
    ui.client.populate(headline, heading);
    await settle();
    const field = ui.input(text);
    expect(field.value).toBe(words);
    expect(words.trim().length).toBeGreaterThan(0);
    expect(ui.client.textFields()).toContain(field);
    expect(ui.buttons(text)).toHaveLength(1);
    const button = ui.buttons(text)[0]!;
    expect(button.textContent).toBe("{+}");
    const siblings = button.parentNode!.childNodes;
    expect(siblings[siblings.indexOf(button) + 1]!.textContent).toBe("Format");
    expect(button.closest("[hidden]")).toBeNull();
    expect(field.id).toBe("lg-l1-v2-part-headline-content-headline");
    expect(button.getAttribute("data-dyn-var-target")).toBe(field.id);
    expect(field.hasAttribute("data-inspector-field")).toBe(false);
    expect(field.hasAttribute("data-l1-variable-field")).toBe(false);
    expect(ui.document.querySelector("[data-insp-legacy] [data-dyn-var-target]")).toBeNull();
    expect(ui.client.changes()).toEqual([]);
    const collected = ui.client.collect(heading);
    expect(collected.changed).toBe(false);
    expect(JSON.stringify(collected.record)).toBe(original);
    ui.client.populate(headline, null);
    expect(JSON.stringify(heading)).toBe(original);
  });

  it.each(catalogue.flatMap(group => group.items))("inserts $label at the caret and reopens its saved chip", async item => {
    const { heading, words } = copyParts();
    const ui = page();
    ui.client.populate(headline, heading);
    const at = words.indexOf(" ");
    expect(at).toBeGreaterThan(0);
    Object.assign(ui.input(text), { selectionStart: at, selectionEnd: at });
    ui.buttons(text)[0]!.click();
    const dialog = ui.document.querySelector("#lg-dyn-var-picker")!;
    expect(dialog.hasAttribute("open")).toBe(true);
    await settle();
    expect(ui.client.changes()).toEqual([]);
    dialog.querySelectorAll("[data-dyn-var-list] button").find(option => option.textContent === item.label)!.click();
    await settle();
    const edited = words.slice(0, at) + "{{v:s1}}" + words.slice(at);
    expect(ui.input(text).value).toBe(edited);
    const saved = ui.client.collect(heading);
    const span = item.id === "timer:offer" ? { var: item.id, format: "mmss" } : { var: item.id };
    expect(saved).toEqual({ changed: true, record: {
      ...heading, props: { text: edited, dyn: { vars: { spans: { s1: span } } } },
    } });
    expect(ui.client.changes().map(change => change.path).sort()).toEqual(["props.dyn.vars", "props.text"]);
    expect(ui.document.querySelector('[data-l1-chip="s1"]')?.textContent).toContain(item.label);
    expect(heading.props).toEqual({ text: words });
    const bytes = JSON.stringify(saved.record);
    const reopened = page();
    reopened.client.populate(headline, saved.record);
    await settle();
    expect(reopened.document.querySelector('[data-l1-chip="s1"]')?.textContent).toContain(item.label);
    expect(reopened.client.collect(saved.record).changed).toBe(false);
    expect(JSON.stringify(reopened.client.collect(saved.record).record)).toBe(bytes);
    expect(reopened.client.changes()).toEqual([]);
  });

  it("rebinds on populate, preserves an existing id and skips the new part’s icon field", () => {
    const { heading, choice } = copyParts();
    const original = JSON.stringify(choice);
    const ui = page();
    ui.input(yes).setAttribute("id", "saved-label-id");
    ui.client.populate(headline, heading);
    const previous = ui.buttons(text)[0]!;
    // Clearing the selection emits populate without populating any widget.
    ui.client.populate(headline, null);
    expect(previous.hidden).toBe(true);
    ui.client.populate(yesNo, choice);
    expect(ui.input(yes).value).toBe(choice.props!.yesLabel);
    expect(ui.client.textFields()).toContain(ui.input(icons));
    expect(ui.buttons(icons)).toHaveLength(0);
    expect(ui.buttons(yes)).toHaveLength(1);
    expect(ui.buttons(yes)[0]!.getAttribute("data-dyn-var-target")).toBe("saved-label-id");
    expect(ui.buttons(yes)[0]!.closest("[hidden]")).toBeNull();
    expect(ui.client.collect(choice).changed).toBe(false);
    ui.client.populate(headline, heading);
    expect(ui.buttons(yes)[0]!.hidden).toBe(true);
    expect(ui.buttons(text)).toEqual([previous]);
    expect(previous.hidden).toBe(false);
    expect(ui.client.changes()).toEqual([]);
    expect(JSON.stringify(choice)).toBe(original);
  });

  it("binds text revealed by an opened group and by a tab change without another part selection", () => {
    const { choice } = copyParts();
    const ui = page();
    ui.client.populate(yesNo, choice);
    expect(ui.buttons(requiredMessage)).toHaveLength(0);
    const panel = ui.document.querySelector(`[data-insp-entry="${yesNo}"]`)!;
    ui.input(requiredMessage).closest("details")!.setAttribute("open", "");
    ui.visibilityChanged();
    expect(ui.client.textFields()).toContain(ui.input(requiredMessage));
    expect(ui.buttons(requiredMessage)).toHaveLength(1);
    expect(ui.buttons(yes)[0]!.hidden).toBe(false);
    panel.querySelector('[data-insp-tab-btn="Style"]')!.click();
    ui.visibilityChanged();
    expect(ui.buttons(requiredMessage)[0]!.hidden).toBe(true);
    expect(ui.buttons(yes)[0]!.hidden).toBe(true);
    ui.input(requiredMessage).closest("details")!.removeAttribute("open");
    panel.querySelector('[data-insp-tab-btn="Content"]')!.click();
    ui.visibilityChanged();
    expect(ui.buttons(requiredMessage)[0]!.hidden).toBe(true);
    expect(ui.buttons(yes)[0]!.hidden).toBe(false);
    expect(ui.client.changes()).toEqual([]);
  });
});
