import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { differentHereModule } from "../src/admin/leadgen/looks-copy/studio";
import { declareElements } from "../src/public/leadgen/look/roles";
import { fakeDocument, one } from "./helpers/dyn-look-s6-dom";

const zip = { type: "ZIPInputQuestion", question_id: "property_zip" };
const next = { type: "ContinueButton" };
const section = { public_id: "home-insurance-quote", content: { components: [zip, next] } };

it.each([
  { selected: next, entry: "part-button", role: "button" },
  { selected: zip, entry: "part-zip", role: "input" },
])("Different here offers the declared $entry roles for a home quote's $selected.type", async ({ selected, entry, role }) => {
  const root = fakeDocument().createElement("div");
  // As the editor's own (ui-section-studio.ts inspectorApi.studio): a copy of the open section each time, and nothing typed that still waits.
  const studio = { selected: () => selected, state: () => section, draftSection: () => structuredClone({ content: section.content }),
    waiting: () => [], nameOf: (part: { type: string }) => part.type, on() {} };
  const fetch = async (_url: string, init: { body: string }) => {
    const model = lookPanelRole(JSON.parse(init.body).role);
    return { ok: true, json: async () => ({ engine: "dyn", model, values: {}, grey: {} }) };
  };
  runInNewContext(differentHereModule.script, { window: { fetch, __LG_INSPECTOR__: {
    module(_name: string, impl: any) { impl.mount(root, studio); },
  } } });
  await new Promise(resolve => setTimeout(resolve, 0));

  const picker = one(root, "data-here-role");
  expect(root.hidden).toBe(false);
  expect(picker.disabled).toBe(false);
  const offered = picker.children.map(option => option.value);
  expect(offered).toContain(role);
  expect(offered).toEqual([...new Set(declareElements(entry).map(element => element.role))]);
});
