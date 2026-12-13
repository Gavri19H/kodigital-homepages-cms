import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { validateValue } from "../src/public/leadgen/runtime/validation";
import phoneFixture from "./fixtures/leadgen-rework/phone-mask.json";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const sections = "/api/admin/leadgen/sections";
const message = "Check the digits and try again.";
const legacyFormats = [
  ["international preset", "e164_intl"],
  ["Israel preset", "il"],
  ["NANP preset", "nanp"],
  ["custom regex", { custom: { mask: "000-0000", message: "Seven digits.", regex: "^0\\d{6}$" } }],
] as const;
const spacedMask = { mask: { message: "  Original message.  ", pattern: " (3) 3-4 " } };
let db: SqliteDb;
beforeEach(() => { db = createDb(); });
afterEach(() => { db.close(); });

function contentWith(format: unknown): LeadgenSectionContent {
  const content = structuredClone(phoneFixture) as LeadgenSectionContent;
  const props = content.components[0]!.props!;
  if (format === undefined) delete props.phone_format;
  else props.phone_format = format;
  return content;
}

async function createSection(content: LeadgenSectionContent) {
  const result = await call(db, "POST", sections, {
    section_name: "Callback", activity: "quote_funnel", vertical: "life", headline_text: "Your phone number",
    content_json: JSON.stringify(content),
  });
  expect(result.status, JSON.stringify(result.json)).toBe(201);
  return result.json.public_id as string;
}

async function openStudio(id: string) {
  const document = miniDocument(await page(db, `/admin/leadgen/sections/${id}/edit?inspector=1`));
  const script = document.querySelectorAll("script").at(-1)!.textContent;
  function between(start: string, end: string) {
    const from = script.indexOf(start);
    const to = script.indexOf(end, from + start.length);
    if (from < 0 || to < 0) throw new Error(`Missing Studio script between ${start} and ${end}`);
    return script.slice(from, to);
  }
  const afterModelChange = vi.fn();
  // Use the served phone controls, their event handlers and the actual PATCH serializer.
  const ui = runInNewContext([
    "(function () {",
    between("  var dataEl =", "  var ROLE_VALUES ="),
    between("  function cloneJson(", "  function clearChildren("),
    between("  function typeMeta(", "  function typeLabel("),
    between("  var ACCEPT_TYPE_FORMAT =", "  function setAcceptFormat("),
    between("  function findRefIn(", "  function breadcrumbText("),
    between("  function ensureObj(", "  function showRenameWarning("),
    between("  var PHONE_MASK_LITERALS =", "  // --- dependencies"),
    between("  var phoneMaskEl =", "  var contentModeEls ="),
    between("  function collectSection()", "  // §8.2 save-time warning"),
    "var selectedQuestionId = state.content.components[0].question_id;",
    "populatePhoneFormatControls(selectedNode());",
    "return { collectPhoneFormat, collectSection }; }());",
  ].join("\n"), { document, afterModelChange }) as {
    collectPhoneFormat(): void;
    collectSection(): { content_json: string };
  };
  return {
    ...ui, afterModelChange,
    pattern: document.querySelector("[data-phone-mask-pattern]")!,
    message: document.querySelector("[data-phone-mask-message]")!,
    async save() {
      const result = await call(db, "PATCH", sections + "/" + id, ui.collectSection());
      expect(result.status, JSON.stringify(result.json)).toBe(200);
      const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(id);
      return (row as { content_json: string }).content_json;
    },
  };
}

it.each(legacyFormats)("keeps the %s byte-identical when only the wrong-answer message is edited", async (_name, format) => {
  const expected = contentWith(format);
  const id = await createSection(expected);
  const ui = await openStudio(id);
  expect(ui.pattern.value).toBe("");
  ui.message.value = message;
  ui.message.fire("input");
  ui.message.fire("change");
  ui.collectPhoneFormat();

  expected.components[0]!.props!.error_text = message;
  const saved = await ui.save();
  expect(saved).toBe(JSON.stringify(expected));
  expect(ui.afterModelChange).toHaveBeenCalledTimes(1);
  expect((await openStudio(id)).message.value).toBe(message);
  const phone = toPublicComponent((JSON.parse(saved) as LeadgenSectionContent).components[0]!);
  expect(validateValue(phone, "wrong", true)).toEqual([{ code: "phone_format", message }]);
});

it.each([...legacyFormats, ["authored mask", spacedMask], ["absent format", undefined]] as const)(
  "makes zero database writes on an untouched open and save with %s", async (_name, format) => {
    const content = contentWith(format);
    const ui = await openStudio(await createSection(content));
    const writes = db.prepare("SELECT total_changes() AS count");
    const before = writes.get();
    ui.collectPhoneFormat();
    expect(await ui.save()).toBe(JSON.stringify(content));
    expect(writes.get()).toEqual(before);
    expect(ui.afterModelChange).not.toHaveBeenCalled();
  },
);

it("edits and clears only the mask message, keeping literal spaces in the pattern", async () => {
  const content = contentWith(spacedMask);
  const ui = await openStudio(await createSection(content));
  ui.message.value = message;
  ui.message.fire("input");
  expect(await ui.save()).toBe(JSON.stringify(contentWith({ mask: { message, pattern: spacedMask.mask.pattern } })));
  ui.message.value = "";
  ui.message.fire("change");
  expect(await ui.save()).toBe(JSON.stringify(contentWith({ mask: { pattern: spacedMask.mask.pattern } })));
});

it("keeps the mask's own message when clearing a separate validation override", async () => {
  const content = contentWith(spacedMask);
  content.components[0]!.props!.error_text = message;
  const ui = await openStudio(await createSection(content));
  expect(ui.message.value).toBe(message);
  ui.message.value = "";
  ui.message.fire("input");
  ui.message.fire("change");
  ui.collectPhoneFormat();
  expect(await ui.save()).toBe(JSON.stringify(contentWith(spacedMask)));
});

it("changes an authored pattern without trimming its untouched message", async () => {
  const ui = await openStudio(await createSection(contentWith(spacedMask)));
  ui.pattern.value = "3-4";
  ui.pattern.fire("change");
  expect(await ui.save()).toBe(JSON.stringify(contentWith({ mask: { pattern: "3-4", message: spacedMask.mask.message } })));
});
