import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const sections = "/api/admin/leadgen/sections";
const street = { field: "street" };
const city = { field: "city" };
const billingCity = { field: "city", label: "Billing city ", required: false, validation: "none" };
type Props = Record<string, unknown>;
let db: SqliteDb;
beforeEach(() => { db = createDb(); });
afterEach(() => { db.close(); });

function contentWith(props?: Props): LeadgenSectionContent {
  return { components: [{
    type: "AddressAutocompleteQuestion", question_id: "q_address", internal_field: "home_address", answer_type: "object",
    ...(props && { props }),
  }] };
}

async function open(props?: Props) {
  const created = await call(db, "POST", sections, {
    section_name: "Address", activity: "quote_funnel", vertical: "life", headline_text: "Where do you live?",
    content_json: JSON.stringify(contentWith(props)),
  });
  expect(created.status, JSON.stringify(created.json)).toBe(201);
  const id = created.json.public_id as string;
  const document = miniDocument(await page(db, `/admin/leadgen/sections/${id}/edit?inspector=1`));
  const script = document.querySelectorAll("script").at(-1)!.textContent;
  function between(start: string, end: string) {
    const from = script.indexOf(start), to = script.indexOf(end, from + start.length);
    if (from < 0 || to < 0) throw new Error(`Missing Studio script between ${start} and ${end}`);
    return script.slice(from, to);
  }
  const afterModelChange = vi.fn();
  const ui = runInNewContext([
    "(function () {",
    between("  var dataEl =", "  var ROLE_VALUES ="),
    between("  function cloneJson(", "  function newQuestionId("),
    between("  function typeMeta(", "  function typeLabel("),
    between("  function findRefIn(", "  function breadcrumbText("),
    between("  function mapsKeyIsConfigured(", "  function renderMapsJobRiskBanner("),
    between("  function ensureObj(", "  function showRenameWarning("),
    between("  var ADDRESS_FIELD_KINDS =", "  function collectChoices("),
    between("  var addressAddEl =", "  var bulkApply ="),
    between("  function collectSection()", "  // §8.2 save-time warning"),
    "var selectedQuestionId = state.content.components[0].question_id;",
    "populateAddressFieldSet(selectedNode());",
    "return { collectAddressFields, collectSection }; }());",
  ].join("\n"), { document, afterModelChange }) as {
    collectAddressFields(): void;
    collectSection(): { content_json: string };
  };
  const list = document.querySelector("[data-address-rows]")!;
  function edit(index: number, control: string, value: string | boolean) {
    const input = list.children[index]!.querySelector(`[data-address-field-${control}]`)!;
    if (typeof value === "boolean") input.checked = value;
    else input.value = value;
    input.fire(input.tagName === "INPUT" && typeof value === "string" ? "input" : "change");
  }
  async function expectSaved(expectedProps?: Props) {
    const body = ui.collectSection();
    expect(validateSectionContent(JSON.parse(body.content_json)).errors).toEqual([]);
    const saved = await call(db, "PATCH", sections + "/" + id, body);
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(id) as { content_json: string } | undefined;
    expect(row?.content_json).toBe(JSON.stringify(contentWith(expectedProps)));
  }
  return { document, list, edit, collect: ui.collectAddressFields, afterModelChange, expectSaved };
}

it.each([
  ["sparse", city], ["explicit defaults and trailing space", billingCity],
  ["unknown keys", { field: "city", extra: { aliases: ["town"] } }],
] as const)("keeps the city row byte-identical (%s) when only the street label changes", async (_name, savedCity) => {
  const ui = await open({ fields: [street, savedCity] });
  ui.edit(0, "label", "Street line");
  ui.collect();
  await ui.expectSaved({ fields: [{ field: "street", label: "Street line" }, savedCity] });
  expect(ui.afterModelChange).toHaveBeenCalledTimes(1);
});

it.each([
  ["kind", "state", { field: "state" }],
  ["mode", "manual", { mode: "manual" }],
  ["validation", "zip5", { validation: "zip5" }],
  ["required", true, { required: true }],
] as const)("changes only the edited row's %s", async (control, value, change) => {
  const row = { field: "street", extra: 7, label: "Street ", validation: "none", required: false };
  const ui = await open({ fields: [row, billingCity] });
  ui.edit(0, control, value);
  await ui.expectSaved({ fields: [{ ...row, ...change }, billingCity] });
});

const custom = { message: "  Enter the address. ", extra: "kept", regex: " [A-Z]+ " };
it("keeps the exact custom pattern when only its message changes or clears", async () => {
  const ui = await open({ fields: [{ field: "street", validation: custom }, city] });
  ui.edit(0, "pattern-message", "Enter a street name.");
  await ui.expectSaved({ fields: [{ field: "street", validation: { ...custom, message: "Enter a street name." } }, city] });
  ui.edit(0, "pattern-message", "");
  await ui.expectSaved({ fields: [{ field: "street", validation: { extra: custom.extra, regex: custom.regex } }, city] });
});

it("keeps the saved message when only the pattern changes, and removes only a rule switched off", async () => {
  const ui = await open({ fields: [{ field: "street", validation: custom }, billingCity] });
  ui.edit(0, "pattern", "^[A-Z]+$");
  await ui.expectSaved({ fields: [{ field: "street", validation: { ...custom, regex: "^[A-Z]+$" } }, billingCity] });
  ui.edit(0, "validation", "none");
  await ui.expectSaved({ fields: [street, billingCity] });
});

it("moves each row with its stored keys and keeps them when a sibling is removed", async () => {
  const row = { extra: { type: "billing" }, ...billingCity };
  const ui = await open({ fields: [street, row] });
  const [first, second] = ui.list.children;
  // mini-dom lacks the native insertion operation used by Studio's dragover listener.
  Object.assign(ui.list, { insertBefore(child: MiniNode, before: MiniNode) {
    ui.list.removeChild(child);
    ui.list.childNodes.splice(ui.list.childNodes.indexOf(before), 0, child);
    child.parentNode = ui.list;
  } });
  second!.fire("dragstart");
  const aboveFirst = { target: first!, clientY: 0 };
  first!.fire("dragover", aboveFirst);
  second!.fire("dragend");
  await ui.expectSaved({ fields: [row, street] });
  first!.querySelector("[data-address-remove]")!.click();
  await ui.expectSaved({ fields: [row] });
});

it.each([
  ["stored rows", { fields: [street, billingCity] }], ["implicit rows", undefined], ["empty props", {}],
] as const)("writes nothing on open, collect and save with %s", async (_name, props) => {
  const ui = await open(props);
  const writes = db.prepare("SELECT total_changes() AS count");
  const before = writes.get();
  ui.collect();
  await ui.expectSaved(props);
  expect(writes.get()).toEqual(before);
  expect(ui.afterModelChange).not.toHaveBeenCalled();
});

it("restores implicit rows when an edit is changed back before saving", async () => {
  const ui = await open();
  ui.edit(0, "mode", "manual");
  ui.edit(0, "mode", "autofill");
  await ui.expectSaved();
});

it("adds the usual explicit mode to a new row and preserves the existing rows", async () => {
  const ui = await open({ fields: [street, billingCity] });
  ui.document.querySelector("[data-address-add]")!.click();
  ui.document.querySelector('[data-address-add-kind="zip"]')!.click();
  await ui.expectSaved({ fields: [street, billingCity, { field: "zip", mode: "autofill" }] });
});

it("keeps the Plain preset's single manual Address row", async () => {
  const ui = await open({ fields: [street, city] });
  ui.document.querySelector("[data-address-preset-plain]")!.click();
  await ui.expectSaved({ fields: [{ field: "full_address", mode: "manual", label: "Address" }] });
});
