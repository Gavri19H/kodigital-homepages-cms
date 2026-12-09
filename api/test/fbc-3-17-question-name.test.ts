import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-questions";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import copiedSections from "./fixtures/fbc-8a-live-sections.json";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
type SectionRow = Pick<(typeof copiedSections)[number], "id" | "public_id" | "content_json">;
const rows: SectionRow[] = existsSync(liveCopy) ? JSON.parse(readFileSync(liveCopy, "utf8")) : copiedSections;
const contact = rows.find(row => row.id === 43)!;

function contactSection() {
  const content: LeadgenSectionContent = JSON.parse(contact.content_json);
  const questions = content.components.find(node => node.type === "Stack")!.children!;
  const email = questions.find(node => node.type === "EmailInputQuestion")!;
  const name = questions.find(node => node.type === "NameFieldsGroup")!;
  return { content, questions, email, name };
}

type Inspector = {
  select(node: LeadgenComponentNode): void;
  collect(node: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
};

function openInspector(content: LeadgenSectionContent, live: boolean, fetch?: (path: string) => Promise<Response>) {
  const document = miniDocument(renderInspectorV2(
    { live, sectionPublicId: contact.public_id, quoteId: null }, { entries: ["part-name", "part-email", "part-phone"] },
  ));
  const client: Inspector = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { window: {}, document, fetch });
  let selected: LeadgenComponentNode;
  Object.assign(client, { studio: { selected: () => selected, state: () => ({ public_id: contact.public_id, content }) } });
  return {
    client,
    select(node: LeadgenComponentNode) {
      selected = node;
      client.select(node);
      const panel = document.querySelector(`[data-insp-entry="${entryForNode(node)}"]`)!;
      expect(panel.hidden).toBe(false);
      return panel.querySelector(`[data-insp-control="${entryForNode(node)}/action/name-in-reports"]`)!;
    },
  };
}

it("binds 16 report names to the live-locked question_key and gives reasons for the three pending controls", () => {
  const entries = CATALOGUE.filter(entry => entry.group === "Parts · Questions");
  const questions = entries.filter(entry => !entry.inside);
  expect(questions).toHaveLength(19);
  expect(entries.filter(entry => entry.inside).map(entry => entry.id)).toEqual(["part-answers-table"]);
  expect(spec.bindings["part-answers-table/action/name-in-reports"]).toBeUndefined();

  // contract B4, L3-17 (round 15)
  const pendingReasons = {
    "part-car/action/name-in-reports": "Bound with the car part once conformance can build a valid car sample without the live copy (Vehicle database needs “This question asks for”; lane 1 conformance).",
    "part-tick-box/action/name-in-reports": "Bound when a stored tick box opens this panel (tick-box routing, L3-16).",
    "part-contact/action/name-in-reports": "Bound when a stored Contact group opens this panel (Contact routing, lane 1 L1-G3-9).",
  };
  const isReportName = (id: string) => id.endsWith("/action/name-in-reports");
  expect(Object.keys(spec.bindings).filter(isReportName)).toHaveLength(16);
  expect(spec.pending.filter(isReportName).sort()).toEqual(Object.keys(pendingReasons).sort());
  expect(spec.pendingReasons).toMatchObject(pendingReasons);

  for (const entry of questions) {
    const id = `${entry.id}/action/name-in-reports`;
    expect(entry.controls.find(control => control.id === id), id).toMatchObject({ tab: "Action", label: "Name in reports", t: "text" });
    if (Object.hasOwn(pendingReasons, id)) {
      expect(spec.bindings[id], id).toBeUndefined();
      continue;
    }
    expect(spec.bindings[id], id).toEqual({
      kind: "scalar", owner: "part", path: "question_key", key: "existing:question_key",
      absentOption: "", lock: { fields: ["question_key"], when: "live" },
    });
  }
});

it.each(["as copied", "with one named question"])("populates and collects the live section %s byte-for-byte", variant => {
  const { content, questions, email } = contactSection();
  // The W0 copy is unnamed. Give one sibling a stored name for the mixed case.
  if (variant === "with one named question") email.question_key = "email";
  const before = variant === "as copied" ? contact.content_json : JSON.stringify(content);
  const ui = openInspector(content, true);
  for (const [index, node] of questions.entries()) {
    const input = ui.select(node).querySelector("[data-insp-input]")!;
    expect(input.value).toBe(node.question_key ?? "");
    expect(input.disabled).toBe(true);
    const saved = ui.client.collect(node);
    expect(saved.changed).toBe(false);
    questions[index] = saved.record;
  }
  expect(JSON.stringify(content)).toBe(before);
});

it("writes only question_key, clears it on empty input, and reports duplicate names through section validation", () => {
  const { content, questions, email, name } = contactSection();
  name.question_key = "first_name";
  const id = "part-email/action/name-in-reports";
  function edit(node: LeadgenComponentNode, value: string) {
    const state = load(node, { live: false });
    touch(state, id);
    return collect(state, spec.bindings, () => value, () => { throw new Error("Unexpected widget edit"); });
  }
  const emailIndex = questions.indexOf(email);
  const saved = edit(email, "email");
  expect(saved).toEqual({ record: { ...email, question_key: "email" }, changed: true, paths: ["question_key"] });
  questions[emailIndex] = saved.record as LeadgenComponentNode;
  expect(validateSectionContent(content).errors).toEqual([]);
  expect(edit(questions[emailIndex]!, "")).toEqual({ record: email, changed: true, paths: ["question_key"] });

  questions[emailIndex] = edit(email, "first_name").record as LeadgenComponentNode;
  expect(validateSectionContent(content)).toMatchObject({ ok: false, errors: [{
    code: "duplicate_question_key", path: `components[2].children[${emailIndex}].question_key`,
    message: "Another question already uses the 'Analytics label' 'first_name' — each question needs its own. Rename one of them.",
  }] });
});

it("enables a live report name only after confirming Unlock on its usage report", async () => {
  const { content, email } = contactSection();
  email.question_key = "previous_email";
  const path = `/api/admin/leadgen/sections/${contact.public_id}`;
  const ui = openInspector(content, true, async url => {
    if (url === path + "/usage") return Response.json({ live_funnels: 1, usage: { variants: [], rules: [] } });
    if (url !== path) throw new Error(`Unexpected request ${url}`);
    return Response.json({ content_json: content, offer_values: [], answer_maps: [{
      question_id: email.question_id, question_key: email.question_key, internal_field: email.internal_field,
      offer_id: 1, offer_payload_field_path: "contact.email",
    }] });
  });
  const field = ui.select(email);
  const input = field.querySelector("[data-insp-input]")!;
  const unlock = field.querySelector("[data-insp-lock] button")!;
  expect(input.disabled).toBe(true);
  expect(unlock.textContent).toBe("Unlock…");
  unlock.click();
  await vi.waitFor(() => expect(field.querySelector("dialog[open]")?.textContent).toContain("contact.email"));
  expect(input.disabled).toBe(true);
  field.querySelector("[data-insp-lock-confirm]")!.click();
  expect(input.disabled).toBe(false);
  expect(ui.client.collect(email)).toEqual({ record: email, changed: false });
  input.value = "email";
  input.fire("input");
  expect(ui.client.collect(email)).toEqual({ record: { ...email, question_key: "email" }, changed: true });
});
