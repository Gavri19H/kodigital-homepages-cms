import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { part } from "../src/admin/leadgen/inspector/spec/questions/part-answers-table";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { SECTION_STUDIO_SCRIPT, renderSectionStudio } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import fallback from "./fixtures/fbc-8a-live-sections.json";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterEach(() => { vi.restoreAllMocks(); });
vi.setConfig({ testTimeout: 180000 });
const table = "part-answers-table";
const details = table + "/content/answer-details-open-a-row/";
const style = details + "this-answer-s-own-style/";
const assigned = ["picture-or-icon", "btns-6", "clears-the-other-answers-multi-select", "value-sent-to-each-offer",
  "date-rule", "how-many", "next-screen-after-this-answer"].map(key => details + key).concat(
  ["size", "colour", "text-colour", "text", "text-alignment", "picked-look", "btns-7"].map(key => style + key),
  table + "/content/row-tools", table + "/action/answers-drive-routing",
);
const source = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
const rows: { id: number; public_id: string; content_json: string }[] = existsSync(source) ? JSON.parse(readFileSync(source, "utf8")) : fallback;
const bucketId = "lgab_01M980V820GSQF40Y7R980PE58";
const ruleQuote = "lgq_01KZX86X7XNC6FQQQN1N9376SD";

const render = engine.renderInspectorV2;
function open(id = 13, quote: number | null = null, seed?: (node: LeadgenComponentNode) => void) {
  const row = rows.find(item => item.id === id)!;
  const destination = rows.find(item => item.id === 3)!.public_id;
  const content: LeadgenSectionContent = JSON.parse(row.content_json);
  const node = content.components.find(n => n.choices?.length)!;
  seed?.(node);
  const original = structuredClone(content);
  const entry = engine.entryForNode(node)!;
  const view = { public_id: row.public_id, section_name: "Answers", status: "active", activity: "Insurance", vertical: "Car",
    headline_text: "Choose", subheadline_text: null, continue_mode: "button", address_validation_enabled: false, content };
  vi.spyOn(engine, "renderInspectorV2").mockImplementation(ctx => render(ctx, { entries: [entry, table] }));
  const html = renderSectionStudio(view, { status: "ok", publishable: true, required_fields_total: 1, required_missing_total: 0,
    required_mapped_total: 1 }, "", false, 0, false, [], { live: false, sectionPublicId: row.public_id, quoteId: quote });
  const edge = { offer_id: 5, internal_field: node.internal_field, question_id: node.question_id,
    offer_payload_field_path: "company.business_inception", output_value_map: null, provider_expected_type: "string" };
  const section = { ...view, section_settings_loaded: true, answer_maps: [edge], offer_values: [{ offer_id: 5, offer_name: "Partner" }], selected_offers: [5] };
  const doc = miniDocument(html + '<script id="lg-section-data" type="application/json">' + JSON.stringify(section) + '</script>');
  const panel = doc.querySelector('[data-insp-entry="part-answers-table"]')!;
  Object.assign(panel, { insertBefore(el: MiniNode, before: MiniNode | null) {
    if (!before) return panel.appendChild(el);
    el.parentNode?.removeChild(el);
    panel.childNodes.splice(panel.childNodes.indexOf(before), 0, el);
    el.parentNode = panel;
    return el;
  } });
  const fetch = vi.fn(async (url: string, _init?: RequestInit) => {
    if (url.endsWith("/usage")) return Response.json({ usage: { variants: [{ quote_id: 2, quote_public_id: "lgq_a" },
      { quote_id: 3, quote_public_id: "lgq_b" }, { quote_id: 2, quote_public_id: "lgq_a" }],
      rules: [{ link: "/admin/leadgen/quotes/" + ruleQuote + "/edit" }] } });
    if (url.includes("/dyn/screens?")) return Response.json({ screens: [{ id: destination, name: "Age", popup: false }] });
    if (url.endsWith("/answer-buckets")) return Response.json({ fields: [{ field: node.internal_field, values: ["0"],
      buckets: [{ bucket_public_id: bucketId, bucket_name: "Qualified", auction_name: "Business",
        href: "/admin/leadgen/auction/lga_test/edit?tab=rules", op: "neq" }] }] });
    if (url.endsWith(row.public_id)) return Response.json(section);
    return Response.json({});
  });
  const storage = { getItem: () => null, setItem: vi.fn() };
  const script = SECTION_STUDIO_SCRIPT;
  const firstPaint = script.indexOf("  // --- first paint");
  const api = runInNewContext(script.slice(0, firstPaint) + `
    return { select:selectComponent, current:selectedNode, inspect:inspectorApi, save:collectSection }; }());`,
  { document: doc, URL, URLSearchParams, fetch, setTimeout: vi.fn(), clearTimeout: vi.fn(),
    window: { localStorage: storage, location: { search: "?inspector=2" }, addEventListener() {} } });
  api.select(node.question_id);
  doc.querySelector(`[data-insp-entry="${entry}"] [data-insp-view="part-answers-table"]`)!.click();
  const field = (id: string) => panel.querySelector(`[data-insp-control="${id}"]`)!;
  const pick = (id: string, label: string) => {
    const button = field(id).querySelectorAll("button").find(el => el.textContent === label);
    expect(button, id + " " + label).toBeTruthy();
    button!.click();
  };
  const choose = (index: number) => panel.querySelectorAll("[data-inspector-choices] [data-choice-row]")[index]!.click();
  const saved = (): LeadgenSectionContent => JSON.parse(api.save().content_json);
  const answer = () => saved().components.find(part => part.question_id === node.question_id)!;
  return { api, panel, field, pick, choose, saved, answer, original, node, fetch, destination, section, doc, storage };
}

it.each(assigned)("binds %s and removes its pending entry", id => {
  const bound = Object.entries(part.bindings).find(([key, binding]) => key === id || binding.kind === "widget" && binding.covers.includes(id));
  expect(bound).toBeDefined();
  expect(part.pendingReasons[id]).toBeUndefined();
  expect(PENDING_CONTROLS[id]).toBeUndefined();
});

it("opens the real mixed-date answer, edits the amount and unit, and preserves its per-offer membership", () => {
  const ui = open();
  ui.choose(0);
  expect(ui.saved()).toEqual(ui.original);
  expect(ui.api.inspect.changes()).toEqual([]);
  const amount = ui.field(details + "how-many").querySelector("input")!;
  expect(amount.value).toBe("2");
  amount.value = "31"; amount.fire("input");
  ui.pick(details + "date-rule", "Days ago");
  const expected = structuredClone(ui.node);
  Object.assign(expected.choices![0]!, { value_calc: { kind: "date_ago", mixed: true, date_offer_ids: [5], amount: 31, unit: "days" } });
  expect(ui.answer()).toEqual(expected);
  expect(validateSectionContent(ui.saved()).errors).toEqual([]);
  ui.choose(3); // The snapshot sends a fixed value for "0" to offer 5.
  const provider = ui.field(details + "value-sent-to-each-offer").querySelector('[data-p02-offer-value="5"]')!;
  expect(provider.value).toBe("");
  provider.value = "Startup"; provider.fire("input");
  const expectedMap = Object.fromEntries(ui.node.choices!.map(c => [String(c.value), c.value]));
  expectedMap["0"] = "Startup";
  expect(ui.api.save().answer_maps).toEqual([{ ...ui.section.answer_maps[0], output_value_map: expectedMap }]);
  expect(ui.answer()).toEqual(expected);
});

it("keeps the selected marker, other styles, and all other stored answers when editing the selected row", () => {
  const ui = open(13, null, n => { n.choices![1]!.style = { selected_marker: "mark", text_color_hex: "#123456" }; });
  ui.choose(1);
  expect(ui.saved()).toEqual(ui.original);
  ui.pick(style + "text", "Bold");
  ui.pick(style + "size", "Large");
  ui.pick(style + "text-alignment", "Right");
  const expected = structuredClone(ui.node);
  Object.assign(expected.choices![1]!.style!, { emphasis: "strong", size: "l", align: "right" });
  expect(ui.answer()).toEqual(expected);
  const fill = ui.field(style + "colour").querySelector("select")!;
  const ink = ui.field(style + "text-colour").querySelector("select")!;
  expect(ink.value).toBe("#123456");
  fill.value = "success"; fill.fire("change");
  ink.value = "accent"; ink.fire("change");
  ui.pick(style + "picked-look", "Filled");
  ui.pick(style + "size", "Custom px");
  const px = ui.field(style + "size").querySelector("input")!;
  px.value = "72"; px.fire("input");
  const styleDraft = expected.choices![1]!.style!;
  delete styleDraft.text_color_hex;
  Object.assign(styleDraft, { size: { custom_px: 72 }, color_role: "success", text_color_role: "accent", selected_marker: "wash" });
  expect(ui.answer()).toEqual(expected);
  ui.pick(style + "btns-7", "Reset");
  delete expected.choices![1]!.style;
  expect(ui.answer()).toEqual(expected);
});

it("writes only the selected multi answer's clears-the-others membership", () => {
  const ui = open(40);
  ui.choose(1);
  const input = ui.field(details + "clears-the-other-answers-multi-select").querySelector("input")!;
  expect(input.checked).toBe(false);
  expect(ui.saved()).toEqual(ui.original);
  input.checked = true; input.fire("change");
  const expected = structuredClone(ui.node);
  expected.props = { ...expected.props, dyn: { only_this: { values: ["motion sensors"] } } };
  expect(ui.answer()).toEqual(expected);
  ui.pick(details + "btns-6", "Choose emoji");
  const glyph = ui.field(details + "picture-or-icon").querySelector('[aria-label="Choose emoji"]')!;
  expect(glyph.querySelectorAll("option").length).toBeGreaterThan(1);
  glyph.value = "⭐"; glyph.fire("change");
  expect(ui.answer().props?.dyn).toEqual({ only_this: { values: ["motion sensors"] }, answer_media: {
    place: "left", size: "m", items: { "motion sensors": { kind: "emoji", emoji: "⭐" } },
  } });
  const originalRows = ui.answer().choices!;
  ui.pick(table + "/content/row-tools", "Duplicate");
  const duplicated = ui.answer().choices!;
  expect(duplicated[2]).toEqual({ ...originalRows[1], value: "motion sensors_copy", analytics_id: "motion sensors_copy" });
  ui.pick(table + "/content/row-tools", "Move up");
  expect(ui.answer().choices![1]).toEqual(duplicated[2]);
  ui.pick(table + "/content/row-tools", "Remove");
  expect(ui.answer().choices).toEqual(originalRows);
});

it.each([null, 2])("uses the section's actual funnels to show screens and read-only Auction links (quote %s)", async quote => {
  const ui = open(13, quote);
  ui.choose(1);
  const pick = ui.field(details + "next-screen-after-this-answer").querySelector("select")!;
  await vi.waitFor(() => expect(pick.querySelectorAll("option").some(o => o.value === ui.destination)).toBe(true));
  const route = ui.field(table + "/action/answers-drive-routing");
  await vi.waitFor(() => expect(route.querySelector("a")?.getAttribute("href")).toBe("/admin/leadgen/auction/lga_test/edit?tab=rules"));
  expect(ui.saved()).toEqual(ui.original);
  // Design: checklist D-10, S0 ruling on rows 1524 and 1537. Both editor-only switches are developer tools: no panel draws them.
  // Their new home, the developer page, is asserted in dyn-r7-catalogue-editor.test.ts (label, off or on at first, what they draw, kept after a reload, no write).
  expect(ui.doc.querySelectorAll("[data-insp-control]").filter(row => /Show (which offer each answer reaches|saved values on the preview)/
    .test(row.textContent + row.querySelectorAll("input").map(input => input.getAttribute("aria-label")).join())).map(row => row.getAttribute("data-insp-control"))).toEqual([]);
  expect(ui.doc.querySelector("[data-studio-overlay-toggle]")).toBeNull();
  expect(ui.storage.setItem).not.toHaveBeenCalled();
  expect(ui.api.inspect.changes()).toEqual([]);
  expect(ui.saved()).toEqual(ui.original);
  pick.value = ui.destination; pick.fire("change");
  expect(ui.answer().props?.dyn).toEqual({ after_answer: { then: "go_to", go_to: { [String(ui.node.choices![1]!.value)]: ui.destination } } });
  // Studio preloads the part's popup choices. The answer table independently
  // requests JSON for each distinct destination funnel.
  const screens = ui.fetch.mock.calls.filter(([url]) => url.includes("/dyn/screens?"));
  const path = (id: string) => "/api/admin/leadgen/dyn/screens?quote_id=" + id;
  expect(screens.filter(([, init]) => !init).map(([url]) => url).sort())
    .toEqual((quote ? ["2"] : []).map(path).sort());
  expect(screens.filter(([, init]) => init).map(([url]) => url).sort())
    .toEqual((quote ? ["2"] : [ruleQuote, "lgq_a", "lgq_b"]).map(path).sort());
});

it("shows a row's inherited destination and removes only its override when returning to it", async () => {
  const fallback = rows.find(row => row.id === 3)!.public_id;
  const ui = open(13, null, node => {
    node.props = { ...node.props, dyn: { after_answer: { then: "go_to", go_to: { "*": fallback } } } };
  });
  ui.choose(1);
  const select = ui.field(details + "next-screen-after-this-answer").querySelector("select")!;
  await vi.waitFor(() => expect(select.value).toBe(fallback));
  expect(ui.saved()).toEqual(ui.original);
  const override = open(13, null, node => {
    node.props = { ...node.props, dyn: { after_answer: { then: "go_to", go_to: {
      "*": fallback, [String(node.choices![1]!.value)]: rows.find(row => row.id === 22)!.public_id,
    } } } };
  });
  override.choose(1);
  const other = override.field(details + "next-screen-after-this-answer").querySelector("select")!;
  other.value = ""; other.fire("change");
  expect((override.answer().props!.dyn as { after_answer: unknown }).after_answer).toEqual({ then: "go_to", go_to: { "*": fallback } });
});
it("hides delegated styles on a dropdown and preserves dormant legacy button glyphs", () => {
  const dropdown = open(15);
  dropdown.choose(0);
  expect(dropdown.field(details + "btns-6").hidden).toBe(true);
  expect(dropdown.field(style + "btns-7").hidden).toBe(true);
  const buttons = open(41);
  buttons.choose(0);
  expect(buttons.node.choices![0]!.icon).toBe("★");
  buttons.pick(style + "size", "Medium");
  buttons.pick(style + "text", "Regular");
  const media = buttons.field(details + "picture-or-icon");
  expect(media.querySelector('[data-insp-option="None"]')!.getAttribute("aria-pressed")).toBe("true");
  buttons.pick(details + "picture-or-icon", "None");
  expect(buttons.saved()).toEqual(buttons.original);
});

it("preserves native pictures for restoring a hidden answer, validates the visibility group, and renders only that row", () => {
  ensureDynamicRegistered();
  const ui = open(22, null, n => {
    // Two older rows can have the same value and reporting ID. Preserve both native pictures.
    n.choices![1]!.value = n.choices![0]!.value;
    n.choices![1]!.analytics_id = n.choices![0]!.analytics_id;
  });
  ui.choose(1);
  expect(ui.saved()).toEqual(ui.original);
  ui.pick(details + "picture-or-icon", "None");
  const result = ui.answer();
  expect(result.choices).toEqual(ui.node.choices);
  const group = dynOptionGroups().find(item => item.key === "hidden_answer_media")!;
  expect(group).toBeTruthy();
  const value = (result.props?.dyn as { hidden_answer_media?: unknown } | undefined)?.hidden_answer_media;
  expect(value).toEqual({ rows: [{ value: "buick", analytics_id: "buick", occurrence: 1 }] });
  expect(group.validate(value, result)).toEqual([]);
  expect(group.validate({ rows: [{ value: "unknown", analytics_id: "missing", occurrence: 0 }] }, result)).not.toEqual([]);
  const button = '<button data-lg-choice="buick" data-analytics-id="buick">';
  const html = button + '<img class="lg-card-img" src="a"></button>' + button + '<img class="lg-card-img" src="b"></button>';
  const preview = group.previewMarkup!(value, result, html);
  expect(preview.startsWith(button)).toBe(true);
  expect(preview).toContain('data-p02-media-hidden><img class="lg-card-img" src="b">');
  expect(group.project(undefined, result)).toBeUndefined();
  ui.pick(details + "btns-6", "Choose emoji");
  const picker = ui.field(details + "picture-or-icon").querySelector('[aria-label="Choose emoji"]')!;
  picker.value = "⭐"; picker.fire("change");
  const edited = ui.answer(), custom = (edited.props?.dyn as { hidden_answer_media: { rows: unknown[] } }).hidden_answer_media;
  expect(edited.choices).toEqual(ui.node.choices);
  const identity = { value: "buick", analytics_id: "buick", occurrence: 1 };
  expect(custom.rows).toEqual([{ ...identity, item: { kind: "emoji", emoji: "⭐" } }]);
  expect(group.validate(custom, edited)).toEqual([]);
  expect(group.previewMarkup!(custom, edited, html).split(button)[1]).toMatch(/src="a".*data-p02-answer-art.*⭐.*src="b"/);
  const picture = (alt: string) => ({ rows: [{ ...identity, item: { kind: "picture", media: "picture.png", alt } }] });
  expect(group.validate(picture(""), edited)).not.toEqual([]);
  expect(group.previewMarkup!(picture("A second Buick"), edited, html)).toContain('alt="A second Buick"');
});

it("removes a deleted pre-picked answer from both carriers while retaining every other stored default", () => {
  const ui = open(40, null, node => {
    const [first, second] = node.choices!;
    node.props = { ...node.props, default: [second!.value, first!.value], defaultValue: [second!.value] };
  });
  expect(ui.saved()).toEqual(ui.original);
  ui.choose(1);
  ui.pick(table + "/content/row-tools", "Remove");
  const node = ui.answer(), original = ui.original.components.find(n => n.question_id === node.question_id)!;
  const expected = structuredClone(original);
  expected.choices!.splice(1, 1);
  expected.props!.default = [original.choices![0]!.value];
  delete expected.props!.defaultValue;
  expect(node).toEqual(expected);
  expect(validateSectionContent(ui.saved()).errors).toEqual([]);
});
