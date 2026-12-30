import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { componentSeedTemplates } from "../src/admin/leadgen/ui-section-studio";
import { flattenComponents, validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import liveSections from "./fixtures/fbc-8a-live-sections.json";
import { miniDocument, parseHtml } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

interface Inspector {
  seedNewPart(type: string): Record<string, unknown>;
  select(node: LeadgenComponentNode): void;
  collect(node: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
}

function openInspector() {
  const document = miniDocument(renderInspectorV2(
    { sectionPublicId: null, quoteId: null, live: true },
    { entries: ["part-name", "part-email", "part-phone"] },
  ));
  const client: Inspector = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { window: { addEventListener() {} }, document });
  return { client, document };
}

it("seeds new Contact children with the four catalogue labels", () => {
  const { client } = openInspector();
  expect(client.seedNewPart("EmailInputQuestion")).toMatchObject({ label: "Email" });
  expect(client.seedNewPart("PhoneInputQuestion")).toMatchObject({ label: "Phone" });
  expect(client.seedNewPart("NameFieldsGroup")).toMatchObject({ firstLabel: "First name", lastLabel: "Last name" });
});

it("validates a seeded Contact stack and renders the label beside each field", () => {
  const { client } = openInspector();
  const contact = ADD_PART_TYPES["part-contact"]!;
  const templates = componentSeedTemplates();
  const children = contact.childTypes!.map((type, index) => {
    const template = templates[type]!;
    return {
      ...template, type, question_id: `q_contact_${index}`,
      ...(template.internal_field === "" && { internal_field: `field_contact_${index}` }),
      props: client.seedNewPart(type),
    };
  });
  const content = { components: [{ type: contact.type, question_id: "q_contact", children }] };
  expect(validateSectionContent(content)).toMatchObject({ ok: true, errors: [] });
  const nodes = parseSectionComponents(JSON.stringify(content));
  const page = parseHtml(renderSectionComponents(nodes, defaultFunnelDesign));
  expect(page.querySelectorAll(".lg-name-group .lg-label").map(el => el.textContent)).toEqual(["First name", "Last name"]);
  for (const [type, label] of [["email", "Email"], ["tel", "Phone"]] as const) {
    const box = page.querySelector(`input[type="${type}"]`)?.closest(".lg-field-boxed");
    expect(box?.querySelector(".lg-label")?.textContent).toBe(label);
  }
});

it.each([
  { type: "EmailInputQuestion", entry: "part-email", fields: [["label", "question-label"]] },
  { type: "PhoneInputQuestion", entry: "part-phone", fields: [["label", "question-label"]] },
  { type: "NameFieldsGroup", entry: "part-name", fields: [["firstLabel", "first-name/label"], ["lastLabel", "last-name/label"]] },
] as const)("opens and collects a copied $type with missing labels byte-for-byte", ({ type, entry, fields }) => {
  const parts = liveSections.flatMap(row => flattenComponents(parseSectionComponents(row.content_json)));
  const node = parts.find(part => part.type === type && fields.every(([prop]) => part.props?.[prop] === undefined))!;
  expect(node).toBeDefined();
  const before = JSON.stringify(node);
  const { client, document } = openInspector();
  client.select(node);
  expect(JSON.stringify(node)).toBe(before);
  const panel = document.querySelector(`[data-insp-entry="${entry}"]`)!;
  expect(panel.hidden).toBe(false);
  for (const [, control] of fields) {
    const input = panel.querySelector(`[data-insp-control="${entry}/content/${control}"]`)!.querySelector("[data-insp-input]");
    expect(input?.value).toBe("");
  }
  const collected = client.collect(node);
  expect(collected.changed).toBe(false);
  expect(JSON.stringify(node)).toBe(before);
  expect(JSON.stringify(collected.record)).toBe(before);
});
