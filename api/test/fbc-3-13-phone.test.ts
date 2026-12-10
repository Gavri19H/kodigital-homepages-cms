import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import * as specs from "../src/admin/leadgen/inspector/spec";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import {
  LEADGEN_PHONE_MASK_ERROR, validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent,
} from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import phoneFixture from "./fixtures/leadgen-rework/phone-mask.json";
import { miniDocument } from "./helpers/mini-dom";

const typingPattern = "part-phone/content/typing-pattern";
const blockSelector = "[data-content-phoneformat-block]";
const savedMessage = "Include all the digits in your callback number.";
// An untouched mask must retain its saved key order. Studio authors pattern first on an edit.
const usFormat = { mask: { message: savedMessage, pattern: "(3) 3-4" } };

beforeAll(() => {
  // Isolate the legacy Studio mask widget. P03 exercises the current catalogue binding on the same stored formats.
  vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([...specs.SPEC_FILES, {
    lane: "3", entries: ["part-phone"], pending: [], bindings: {
      [typingPattern]: {
        kind: "widget", widget: "phone", owns: ["props.phone_format"],
        covers: [typingPattern, "part-phone/content/custom-pattern", "part-phone/content/if-the-answer-is-wrong-say"],
      },
    },
  }]);
  vi.spyOn(specs, "TYPE_MAPS", "get").mockReturnValue([{ PhoneInputQuestion: "part-phone" }, ...specs.TYPE_MAPS]);
});
afterAll(() => { vi.restoreAllMocks(); });

function sectionWithFormat(format: unknown): LeadgenSectionContent {
  const content = structuredClone(phoneFixture) as LeadgenSectionContent;
  const props = content.components[0]!.props!;
  if (format === undefined) delete props.phone_format;
  else props.phone_format = format;
  return content;
}

function studioCode(start: string, end: string): string {
  const from = SECTION_STUDIO_SCRIPT.indexOf(start);
  const to = SECTION_STUDIO_SCRIPT.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error(`Missing Studio script between ${start} and ${end}`);
  return SECTION_STUDIO_SCRIPT.slice(from, to);
}

function openPhone(content: LeadgenSectionContent) {
  const view: StudioSectionView = {
    public_id: "lgs_phone", section_name: "Contact", status: "active", activity: "Insurance", vertical: "Car",
    headline_text: "How can we reach you?", subheadline_text: null, continue_mode: "button",
    address_validation_enabled: false, content,
  };
  const html = renderSectionStudio(view, {
    status: "ok", publishable: true, required_fields_total: 1, required_mapped_total: 1, required_missing_total: 0,
  }, "", false, 0, false, [], { sectionPublicId: view.public_id, quoteId: null, live: true });
  const document = miniDocument(html + `<script id="lg-section-data" type="application/json">${JSON.stringify(view)}</script>`);
  const block = document.querySelector(`[data-insp-legacy] ${blockSelector}`)!;
  const afterModelChange = vi.fn();

  // Run the served bootstrap, mask editor, listeners and section serializer in the same Studio scope.
  const editor = runInNewContext([
    "(function () {",
    studioCode("  var dataEl =", "  var ROLE_VALUES ="),
    studioCode("  function cloneJson(", "  function clearChildren("),
    studioCode("  function typeMeta(", "  function typeLabel("),
    studioCode("  var ACCEPT_TYPE_FORMAT =", "  function setAcceptFormat("),
    studioCode("  function findRefIn(", "  function breadcrumbText("),
    studioCode("  function ensureObj(", "  function showRenameWarning("),
    studioCode("  var PHONE_MASK_LITERALS =", "  // --- dependencies"),
    studioCode("  var phoneMaskEl =", "  var contentModeEls ="),
    studioCode("  function collectSection()", "  // §8.2 save-time warning"),
    "var selectedQuestionId = state.content.components[0].question_id;",
    "inspectorApi.select(selectedNode());",
    "return { collect: function () { return inspectorApi.collect(selectedNode()); }, collectSection: collectSection };",
    "}());",
  ].join("\n"), {
    document, window: {}, afterModelChange, selectComponent() {}, deleteSelectedWithUndo() {}, computeIssues() {},
  }) as {
    collect(): { changed: boolean; record: LeadgenComponentNode };
    collectSection(): { content_json: string };
  };

  const slot = document.querySelector(`[data-insp-control="${typingPattern}"] [data-insp-widget-slot="phone"]`)!;
  expect(block.parentNode).toBe(slot);
  expect(slot.closest('[data-insp-entry="part-phone"]')!.hidden).toBe(false);
  expect(block.hidden).toBe(false);
  return {
    ...editor, afterModelChange, block,
    pattern: block.querySelector("[data-phone-mask-pattern]")!,
    preview: block.querySelector("[data-phone-mask-preview]")!,
    message: block.querySelector("[data-phone-mask-message]")!,
  };
}

it("registers the Studio mask editor with ownership limited to props.phone_format", () => {
  expect(inspectorWidgets().find(widget => widget.id === "phone")).toEqual({
    id: "phone", lane: "3", owns: ["props.phone_format"],
    source: {
      kind: "legacy-dom", selector: blockSelector, populate: "populatePhoneFormatControls", collect: "collectPhoneFormat",
    },
  });
});

it.each([
  ["US mask with an authored message", usFormat, "(3) 3-4", "(___) ___-____", savedMessage],
  ["NANP preset", "nanp", "", "", ""],
  ["international preset", "e164_intl", "", "", ""],
  ["Israel preset", "il", "", "", ""],
  ["legacy custom rule", { custom: { regex: "^[0-9]{7}$", message: "Seven digits, please." } }, "", "", ""],
  ["absent format", undefined, "", "", ""],
] as const)("preserves the exact saved JSON for an untouched %s", (_name, format, pattern, preview, message) => {
  const content = sectionWithFormat(format);
  const before = JSON.stringify(content);
  const originalPhone = JSON.stringify(content.components[0]);
  const ui = openPhone(content);
  expect([ui.pattern.value, ui.preview.textContent, ui.message.value]).toEqual([pattern, preview, message]);
  const result = ui.collect();
  expect(result.changed).toBe(false);
  expect(JSON.stringify(result.record)).toBe(originalPhone);
  expect(ui.collectSection().content_json).toBe(before);
  expect(ui.afterModelChange).not.toHaveBeenCalled();
});

it("saves only the 7-digit chip's mask and renders its scaffold for the visitor", () => {
  const ui = openPhone(sectionWithFormat(usFormat));
  expect(ui.block.querySelectorAll("[data-phone-mask-chip]").map(chip => chip.getAttribute("data-phone-mask-chip")))
    .toEqual(["(3) 3-4", "3-4"]);
  ui.block.querySelector('[data-phone-mask-chip="3-4"]')!.click();
  expect(ui.pattern.value).toBe("3-4");
  expect(ui.preview.textContent).toBe("___-____");
  const json = ui.collectSection().content_json;
  expect(json).toBe(JSON.stringify(sectionWithFormat({ mask: { pattern: "3-4", message: savedMessage } })));
  const saved: LeadgenSectionContent = JSON.parse(json);
  expect(validateSectionContent(saved).errors).toEqual([]);
  const input = miniDocument(renderComponent(saved.components[0]!, defaultFunnelDesign)).querySelector('input[type="tel"]')!;
  expect(input.getAttribute("placeholder")).toBe("___-____");
  expect(input.getAttribute("data-lg-mask-scaffold")).toBe("___-____");
  expect(input.getAttribute("data-lg-mask-digits")).toBe("7");
});

it("previews and collects a custom pattern and message typed into the moved inputs", () => {
  const ui = openPhone(sectionWithFormat("il"));
  ui.pattern.value = "2/3/4";
  ui.pattern.fire("input");
  expect(ui.preview.textContent).toBe("__/___/____");
  ui.message.value = "  Enter nine digits.  ";
  ui.message.fire("change");
  const expected = sectionWithFormat({ mask: { pattern: "2/3/4", message: "Enter nine digits." } });
  expect(ui.collect()).toEqual({ changed: true, record: expected.components[0] });
  expect(ui.collectSection().content_json).toBe(JSON.stringify(expected));
});

it("keeps the saved mask on invalid input and deletes phone_format on an intentional clear", () => {
  const content = sectionWithFormat(usFormat);
  const ui = openPhone(content);
  ui.pattern.value = "0-4";
  ui.pattern.fire("input");
  const error = ui.block.querySelector("[data-phone-mask-error]")!;
  expect(error.hidden).toBe(false);
  expect(error.textContent).toBe(LEADGEN_PHONE_MASK_ERROR);
  expect(ui.collectSection().content_json).toBe(JSON.stringify(content));
  ui.pattern.value = "";
  ui.pattern.fire("change");
  expect(error.hidden).toBe(true);
  expect(ui.collectSection().content_json).toBe(JSON.stringify(sectionWithFormat(undefined)));
});
