import { studioEvents } from "./helpers/mini-dom";
import { setImmediate as nextTurn } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, onTestFinished, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { studioDynClient } from "../src/admin/leadgen/dynamic/studio-slots";
import { widgetServerHtml } from "../src/admin/leadgen/inspector/adapter";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import * as specs from "../src/admin/leadgen/inspector/spec";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import * as foundation from "../src/public/leadgen/dynamic/f";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { varsOption } from "../src/public/leadgen/dynamic/l1/vars-option";
import { registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { fillSpans, type VarSpan } from "../src/public/leadgen/dynamic/shared/variables";
import liveSections from "./fixtures/fbc-8a-live-sections.json";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env } from "./helpers/x06-a2-sqlite";

const entry = "part-date";
const labelControl = entry + "/content/question-label";
const valuesControl = entry + "/content/values-from-answers";
const widget = inspectorWidgets().find(def => def.id === "values")!;
const captured: LeadgenSectionContent = JSON.parse(liveSections.find(row => row.id === 50)!.content_json);
const date = captured.components.find(part => part.type === "DateQuestion")!;
const names = captured.components.filter(part => part.type === "FreeTextQuestion");
const firstNameRef = "answer:q_q_mtpkodmz_81ck";
const lastNameRef = "answer:q_q_mtpkpdwz_1ec8";
type Question = LeadgenComponentNode & { props: { label: string; dyn?: { vars: { spans: Record<string, VarSpan> } } } };

beforeAll(() => {
  registerDynamicLanes([foundation, l1]);
  // Wave B supplies these catalogue bindings. Only the bindings are supplied in memory.
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{
    lane: "3", entries: [entry], pending: [], bindings: {
      [labelControl]: { kind: "scalar", owner: "part", path: "props.label", key: "existing:props.label" },
      [valuesControl]: { kind: "widget", widget: widget.id, covers: [valuesControl], owns: widget.owns },
    },
  }]);
});
afterAll(() => { vi.restoreAllMocks(); });

function question(withChip: boolean): Question {
  // Keep the captured question's identity and settings. The saved span has an explicit format and fallback.
  const saved = { spans: { s1: { fallback: "you", var: firstNameRef, format: "as_is" } } };
  return {
    ...date,
    props: {
      ...date.props,
      label: date.props!.label + (withChip ? " ({{v:s1}} )" : " ()"),
      ...(withChip && { dyn: { vars: saved } }),
    },
  };
}

function afterEnd(this: MiniNode, position: string, sibling: MiniNode) {
  expect(position).toBe("afterend");
  const parent = this.parentNode!;
  parent.childNodes.splice(parent.childNodes.indexOf(this) + 1, 0, sibling);
  sibling.parentNode = parent;
}

function openEditor(node: Question) {
  const sqlite = createDb("0084");
  const bindings = env(sqlite);
  const quoteId = Number(sqlite.prepare(`INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json)
    VALUES (?, 'Application', 'quote_funnel', '[]')`).run(mintPublicId("quote")).lastInsertRowid);
  const section = { public_id: mintPublicId("section"), content: { components: [node] } };
  const insert = sqlite.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (?, ?, 'quote_funnel', 'life', '', ?)`);
  const place = sqlite.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (?, ?, ?)");
  const profile = insert.run(mintPublicId("section"), "Profile", JSON.stringify({ components: names }));
  place.run(quoteId, profile.lastInsertRowid, 0);
  const current = insert.run(section.public_id, "Birthday", JSON.stringify(section.content));
  place.run(quoteId, current.lastInsertRowid, 1);
  const fetch = vi.fn((url: string) => admin.request(url, {}, bindings));
  let consumed = 0;
  async function finishRequests() {
    await nextTurn();
    while (consumed < fetch.mock.results.length) {
      const pending = fetch.mock.results.slice(consumed);
      consumed += pending.length;
      await Promise.all(pending.map(request => request.value));
      await nextTurn();
    }
  }
  onTestFinished(async () => { await finishRequests(); sqlite.close(); });

  const panel = renderInspectorV2({ live: true, sectionPublicId: section.public_id, quoteId }, { entries: [entry] });
  const document = miniDocument(`<body data-lg-quote-id="${quoteId}"><div data-insp-legacy hidden>
    <aside id="lg-studio-inspector"><input type="text" data-inspector-field="label"></aside></div>${panel}</body>`);
  const label = document.querySelector(`[data-insp-control="${labelControl}"]`)!;
  const field = label.querySelector("[data-insp-input]")!;
  // Supply the native DOM methods used by the real picker. The caret is just inside the closing parenthesis.
  Object.assign(field, {
    insertAdjacentElement: afterEnd, selectionStart: node.props.label.length - 1, selectionEnd: node.props.label.length - 1,
    setRangeText(token: string, start: number, end: number) {
      field.value = field.value.slice(0, start) + token + field.value.slice(end);
    },
    dispatchEvent(event: Event) { if (event.bubbles) field.fire(event.type); },
  });
  const create = document.createElement;
  document.createElement = tag => Object.assign(create(tag), { insertAdjacentElement: afterEnd });
  const studio = { ...studioEvents, state: () => section, selected: () => node };
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: {
    studio: typeof studio;
    select(part: Question): void;
    collect(part: Question): { changed: boolean; record: Question };
    changes(): { path: string }[];
  } };
  // Studio loads the group script (which includes VAR_PICKER_SCRIPT) before installing the inspector.
  runInNewContext(studioDynClient()!.script + "\n" + inspectorClientScript(), {
    window, document, state: section, fetch, Event, MutationObserver: class { observe() {} },
  });
  const dialog = document.getElementById("lg-dyn-var-picker")!;
  Object.assign(dialog, { showModal: () => dialog.setAttribute("open", ""), close: () => dialog.removeAttribute("open") });
  const client = window.__LG_INSPECTOR__;
  client.studio = studio;
  client.select(node);
  const slot = document.querySelector(`[data-insp-control="${valuesControl}"] [data-insp-widget-slot="values"]`)!;
  return { field, label, slot, dialog, client, fetch, finishRequests, sectionId: section.public_id, quoteId };
}

it("registers Values from answers as the part's existing vars group", () => {
  expect(widget).toEqual({ id: "values", lane: "3", owns: ["props.dyn.vars"], source: { kind: "dyn-group", groupKey: "vars" } });
  const group = dynInspectorGroups().find(def => def.key === "vars")!;
  expect(group).toMatchObject({ title: "Variables in this part", target: { kind: "component", forTypes: "*" } });
  expect(widgetServerHtml(widget)).toBe(group.html());
});

it("populates a saved label chip and collects the untouched live question byte-for-byte", async () => {
  const node = question(true);
  const before = JSON.stringify(node);
  const ui = openEditor(node);
  expect(ui.field.value).toBe(node.props.label);
  await ui.finishRequests();
  await vi.waitFor(() => {
    expect(ui.label.querySelector('[data-l1-chip="s1"]')?.textContent).toBe("First Name · As is");
    expect(ui.slot.querySelector('[data-l1-span="s1"] select')?.getAttribute("aria-label")).toBe("Format for First Name");
  });
  expect(ui.client.changes()).toEqual([]);
  const collected = ui.client.collect(node);
  expect(collected.changed).toBe(false);
  expect(JSON.stringify(collected.record)).toBe(before);
  expect(JSON.stringify(node)).toBe(before);
});

it.each([false, true])("inserts one earlier answer through the picker (existing chip %s)", async withChip => {
  const node = question(withChip);
  const before = JSON.stringify(node);
  const ui = openEditor(node);
  const button = ui.label.querySelector(`[data-dyn-var-target="${ui.field.id}"]`)!;
  expect(button.closest("[hidden]")).toBeNull();
  button.click();
  expect(ui.dialog.hasAttribute("open")).toBe(true);
  await ui.finishRequests();
  const answer = () => ui.dialog.querySelectorAll("[data-dyn-var-list] button")
    .find(option => option.firstChild?.textContent === "Last Name");
  await vi.waitFor(() => expect(answer()?.querySelector(".var-screen")?.textContent).toBe("Profile"));
  expect(ui.fetch).toHaveBeenCalledWith(`/api/admin/leadgen/dyn/variables?quote_id=${ui.quoteId}&section_id=${ui.sectionId}&before=${node.question_id}`);
  expect(ui.client.changes()).toEqual([]);
  answer()!.click();

  const key = withChip ? "s2" : "s1";
  const expectedLabel = date.props!.label + (withChip ? " ({{v:s1}} {{v:s2}})" : " ({{v:s1}})");
  expect(ui.field.value).toBe(expectedLabel);
  const { changed, record } = ui.client.collect(node);
  const vars = record.props.dyn!.vars;
  expect(changed).toBe(true);
  expect(record.props.label).toBe(expectedLabel);
  expect(vars.spans).toEqual({ ...node.props.dyn?.vars.spans, [key]: { var: lastNameRef } });
  expect(ui.client.changes().map(edit => edit.path).sort()).toEqual(["props.dyn.vars", "props.label"]);
  expect(JSON.stringify(node)).toBe(before);
  expect(varsOption.validate(vars, record)).toEqual([]);
  expect(validateSectionContent({ components: [record] }).errors).toEqual([]);
  const answers = new Map([[firstNameRef, "Alex"], [lastNameRef, "Morgan"]]);
  expect(fillSpans(record.props.label, vars.spans, ref => answers.get(ref)))
    .toBe(date.props!.label + (withChip ? " (Alex Morgan)" : " (Morgan)"));
  await vi.waitFor(() => expect(ui.label.querySelector(`[data-l1-chip="${key}"]`)?.textContent).toBe("Last Name · As is"));
});
