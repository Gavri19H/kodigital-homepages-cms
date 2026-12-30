import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { IDS as P03_WIDGETS } from "../src/admin/leadgen/inspector/widgets/r6/p03-ids";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import {
  LEADGEN_PHONE_MASK_ERROR, validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent,
} from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import phoneFixture from "./fixtures/leadgen-rework/phone-mask.json";
import { miniDocument } from "./helpers/mini-dom";

const typingPattern = "part-phone/content/typing-pattern";
const customPattern = "part-phone/content/custom-pattern";
const wrongMessage = "part-phone/content/if-the-answer-is-wrong-say";
const blockSelector = "[data-content-phoneformat-block]";
const savedMessage = "Include all the digits in your callback number.";
// An untouched mask must retain its saved key order. Studio authors pattern first on an edit.
const usFormat = { mask: { message: savedMessage, pattern: "(3) 3-4" } };

// RULING C-21: no SPEC_FILES / TYPE_MAPS mock. The Studio opens the Phone with the real catalogue binding of
// "Typing pattern" — P03's r6-p03 widget (mode phone) — exactly as an operator sees it.
vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());
// Slow by nature: several seconds a case, on the release too (P07 M2).
vi.setConfig({ testTimeout: 60_000 });
ensureDynamicRegistered();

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
  const afterModelChange = vi.fn();

  // Run the served bootstrap, mask editor, listeners and section serializer in the same Studio scope.
  const editor = runInNewContext([
    "(function () {",
    studioCode("  var dataEl =", "  var ROLE_VALUES ="),
    studioCode("  function cloneJson(", "  function clearChildren("),
    studioCode("  function typeMeta(", "  // --- §6.1.3 undo/redo"), // with typeLabel: the Timing strip names the parts
    studioCode("  var ACCEPT_TYPE_FORMAT =", "  function setAcceptFormat("),
    studioCode("  function findRefIn(", "  function breadcrumbText("),
    // The Section view reads the shown titles on every selection (P07 M2): the page's own lookup, not a stand-in.
    studioCode("  function findBoundNode(", "  // The FIRST (top-most) unbound node"),
    studioCode("  function walkTree(", "  function findRefIn("),
    studioCode("  function ensureObj(", "  function showRenameWarning("),
    studioCode("  var PHONE_MASK_LITERALS =", "  // --- dependencies"),
    studioCode("  var phoneMaskEl =", "  var contentModeEls ="),
    studioCode("  function nodeRowId(", "  function setRowPhones("),
    studioCode("  function clearNodeRow(", "  function countRowMembersInList("),
    studioCode("  function collectSection()", "  // §8.2 save-time warning"),
    "var selectedQuestionId = state.content.components[0].question_id;",
    "inspectorApi.select(selectedNode());",
    "return { collect: function () { return inspectorApi.collect(selectedNode()); }, collectSection: collectSection };",
    "}());",
  ].join("\n"), {
    document, window: { addEventListener() {} }, afterModelChange, selectComponent() {}, deleteSelectedWithUndo() {}, computeIssues() {},
    // The dyn editor widgets read their funnel lists through the admin API; none is needed for the phone format.
    fetch: vi.fn(async () => ({ ok: true, json: async () => ({}) })), URL, URLSearchParams,
  }) as {
    collect(): { changed: boolean; record: LeadgenComponentNode };
    collectSection(): { content_json: string };
  };

  const slot = document.querySelector(`[data-insp-control="${typingPattern}"] [data-insp-widget-slot="${P03_WIDGETS[0]}"]`)!;
  expect(slot).toBeTruthy();
  expect(document.querySelector(`[data-insp-control="${typingPattern}"] [data-insp-widget-slot="phone"]`)).toBeNull();
  expect(slot.closest('[data-insp-entry="part-phone"]')!.hidden).toBe(false);
  const row = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  return {
    ...editor, afterModelChange, slot,
    chips: () => slot.querySelectorAll("button[data-pattern]"),
    chip: (pattern: string) => slot.querySelector(`button[data-pattern="${pattern}"]`)!,
    pressed: () => slot.querySelectorAll('button[data-pattern][aria-pressed="true"]').map(chip => chip.getAttribute("data-pattern")),
    pattern: row(customPattern).querySelector("input")!,
    preview: row(customPattern).querySelector("[data-p03-mask-preview]")!,
    message: row(wrongMessage).querySelector("input")!,
  };
}

it("binds Typing pattern to P03's real widget, which owns the phone format and its message", () => {
  const files = SPEC_FILES.filter(file => file.entries.includes("part-phone"));
  expect(files).toHaveLength(1);
  const questionSpec = files[0]!;
  expect(questionSpec.bindings[typingPattern]).toEqual({
    kind: "widget", widget: P03_WIDGETS[0], owns: ["props.phone_format", "props.error_text"], config: { mode: "phone" },
    covers: [typingPattern, customPattern, wrongMessage],
  });
  expect(questionSpec.pending).not.toContain(typingPattern);
});

it("registers the Studio mask editor with ownership limited to props.phone_format", () => {
  expect(inspectorWidgets().find(widget => widget.id === "phone")).toEqual({
    id: "phone", lane: "3", owns: ["props.phone_format"],
    source: {
      kind: "legacy-dom", selector: blockSelector, populate: "populatePhoneFormatControls", collect: "collectPhoneFormat",
    },
  });
});

it.each([
  ["US mask with an authored message", usFormat, "nanp", "(3) 3-4", "(___) ___-____", savedMessage],
  ["NANP preset", "nanp", "nanp", "", "", ""],
  ["international preset", "e164_intl", "e164_intl", "", "", ""],
  ["Israel preset", "il", "il", "", "", ""],
  ["legacy custom rule", { custom: { regex: "^[0-9]{7}$", message: "Seven digits, please." } }, "custom", "",
    "Saved custom rule: ^[0-9]{7}$", "Seven digits, please."],
  ["absent format", undefined, "nanp", "", "", ""],
] as const)("preserves the exact saved JSON for an untouched %s", (_name, format, chip, pattern, preview, message) => {
  const content = sectionWithFormat(format);
  const before = JSON.stringify(content);
  const originalPhone = JSON.stringify(content.components[0]);
  const ui = openPhone(content);
  expect(ui.chips().map(button => button.getAttribute("data-pattern"))).toEqual(["nanp", "seven_digits", "e164_intl", "il", "custom"]);
  expect(ui.pressed()).toEqual([chip]);
  expect([ui.pattern.value, ui.preview.textContent, ui.message.value]).toEqual([pattern, preview, message]);
  const result = ui.collect();
  expect(result.changed).toBe(false);
  expect(JSON.stringify(result.record)).toBe(originalPhone);
  expect(ui.collectSection().content_json).toBe(before);
  expect(ui.afterModelChange).not.toHaveBeenCalled();
});

it("saves only the 7-digit chip's mask and renders its scaffold for the visitor", () => {
  const ui = openPhone(sectionWithFormat(usFormat));
  ui.chip("seven_digits").click();
  expect(ui.pressed()).toEqual(["seven_digits"]);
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

it("previews and collects a custom pattern and message typed into the covered rows", () => {
  const ui = openPhone(sectionWithFormat("il"));
  expect(ui.pattern.disabled).toBe(true);
  ui.chip("custom").click();
  expect(ui.pattern.disabled).toBe(false);
  ui.pattern.value = "2/3/4";
  ui.pattern.fire("input");
  expect(ui.preview.textContent).toBe("__/___/____");
  ui.message.value = "  Enter nine digits.  ";
  ui.message.fire("change");
  const expected = sectionWithFormat({ mask: { pattern: "2/3/4", message: "Enter nine digits." } });
  expect(ui.collect()).toEqual({ changed: true, record: expected.components[0] });
  expect(ui.collectSection().content_json).toBe(JSON.stringify(expected));
  expect(validateSectionContent(expected).errors).toEqual([]);
});

it("keeps the saved mask on invalid input and drops phone_format on an intentional clear, keeping its message", () => {
  const content = sectionWithFormat(usFormat);
  const ui = openPhone(content);
  ui.chip("custom").click();
  expect(ui.pattern.value).toBe("(3) 3-4");
  ui.pattern.value = "0-4";
  ui.pattern.fire("input");
  expect(ui.preview.textContent).toBe(LEADGEN_PHONE_MASK_ERROR);
  // P03 refuses the save with the mask error (the operator sees it); the saved mask is never overwritten.
  expect(() => ui.collectSection()).toThrow(LEADGEN_PHONE_MASK_ERROR);
  expect(JSON.stringify(content)).toBe(JSON.stringify(sectionWithFormat(usFormat)));
  ui.pattern.value = "";
  ui.pattern.fire("change");
  expect(ui.preview.textContent).toBe("");
  // P03 keeps "If the answer is wrong, say" when the pattern goes: the message moves to props.error_text.
  const cleared = sectionWithFormat(undefined);
  cleared.components[0]!.props!.error_text = savedMessage;
  const json = ui.collectSection().content_json;
  expect(json).toBe(JSON.stringify(cleared));
  expect(validateSectionContent(JSON.parse(json)).errors).toEqual([]);
});

it("keeps marking the other rows while the typing pattern is half typed", () => {
  const ui = openPhone(sectionWithFormat(usFormat));
  const rows = ui.slot.closest('[data-insp-entry="part-phone"]')!.querySelectorAll('[data-insp-control^="part-phone/style/"]');
  const marked = () => rows.filter(row => row.hasAttribute("data-here-set")).map(row => row.getAttribute("data-insp-control"));
  const before = marked();
  ui.chip("custom").click();
  ui.pattern.value = "0-4";
  ui.pattern.fire("input");
  const row = rows.find(item => !item.hidden && !item.hasAttribute("data-here-set") &&
    item.querySelectorAll("[data-insp-option]").some(option => !option.disabled && option.getAttribute("aria-pressed") !== "true"))!;
  row.querySelectorAll("[data-insp-option]").find(option => !option.disabled && option.getAttribute("aria-pressed") !== "true")!.click();
  expect(marked().sort()).toEqual([...before, row.getAttribute("data-insp-control")].sort());
  // The half value stays in its box with its message, and Save still refuses it.
  expect(ui.pattern.value).toBe("0-4");
  expect(ui.preview.textContent).toBe(LEADGEN_PHONE_MASK_ERROR);
  expect(() => ui.collectSection()).toThrow(LEADGEN_PHONE_MASK_ERROR);
});
