import { equipPanel } from "./helpers/compact-panel-dom";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-questions";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT, type StudioSectionView } from "../src/admin/leadgen/ui-section-studio";
import { flattenComponents, validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { answerMediaPreviewCss } from "../src/public/leadgen/dynamic/l2/media";
import { dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import liveSections from "./fixtures/fbc-8a-live-sections.json";
import { computedLayers, parseDom, rulesFor, visiblePage } from "./helpers/leadgen-visible-paint";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
beforeAll(ensureDynamicRegistered);
afterAll(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const yesNoLook = "part-yes-no/style/look";
const path = "props.dyn.choice_look.look";
const ctx = { sectionPublicId: null, quoteId: null, live: true };
const yesNo: LeadgenComponentNode = { type: "TwoButtonYesNo", question_id: "q_walk", internal_field: "walk", answer_type: "boolean" };
const choice: LeadgenComponentNode = {
  type: "ButtonAnswerGroup", question_id: "q_activity", internal_field: "activity", answer_type: "enum",
  choices: [
    { label: "Mostly sitting", value: "sitting", analytics_id: "sitting" },
    { label: "Lightly active", value: "walking", analytics_id: "walking" },
  ],
};

function withLayout(node: LeadgenComponentNode, settings: Record<string, unknown>): LeadgenComponentNode {
  return { ...node, props: { ...node.props, dyn: { choice_look: settings } } };
}

function validateLook(node: LeadgenComponentNode, look: string) {
  const group = dynOptionGroups().find(def => def.key === "choice_look")!;
  const value = (node.props!.dyn as { choice_look: Record<string, unknown> }).choice_look;
  expect(value.look).toBe(look);
  expect(group.validate(value, node)).toEqual([]);
  expect(validateSectionContent({ components: [node] })).toMatchObject({ ok: true, errors: [] });
}

function answerLayout(node: LeadgenComponentNode) {
  const group = dynInspectorGroups().find(def => def.key === "choice_look")!;
  const document = miniDocument(`<section id="layout">${group.html()}</section>`);
  const root = document.getElementById("layout")!;
  type Editor = Record<"populate" | "collect", (node: LeadgenComponentNode, root: MiniNode) => void>;
  const register = vi.fn<(_key: string, editor: Editor) => void>();
  runInNewContext(group.script, { document, window: { __LG_STUDIO_DYN__: { group: register } } });
  const editor = register.mock.calls[0]![1];
  editor.populate(node, root);
  return {
    collect: () => editor.collect(node, root),
    field: (name: string) => root.querySelector(`[data-l2="look-${name}"]`)!,
  };
}

it("keeps the opened JSON and changes only phone columns beside the stored circle look", () => {
  const settings = { look: "list_circles", label: "hidden", phone_cols: 1, subtitles: true };
  const node = withLayout(choice, settings);
  const original = JSON.stringify(node);
  const layout = answerLayout(node);
  layout.collect();
  expect(JSON.stringify(node)).toBe(original);
  layout.field("phone-cols").value = "2";
  layout.collect();
  expect(JSON.stringify(node)).toBe(JSON.stringify(withLayout(choice, { ...settings, phone_cols: 2 })));
});

it.each([
  { type: "TwoButtonYesNo", saved: { order: "no_first", look: "stacked" } },
  { type: "DropdownQuestion", saved: { dropdown_look: "scroll_wheel" } },
  { type: "ButtonAnswerGroup", saved: { car_look: "logo_tiles", future: { pieces: ["a", 7] } } },
] as const)("keeps sibling settings when the label is cleared on $type", ({ type, saved }) => {
  const node = withLayout({ type, question_id: "q_layout" }, { ...saved, label: "hidden" });
  const layout = answerLayout(node);
  layout.field("label").value = "";
  layout.collect();
  expect(JSON.stringify(node.props!.dyn)).toBe(JSON.stringify({ choice_look: saved }));
});

it("removes Answer layout when its last field is cleared", () => {
  const node = withLayout(choice, { label: "hidden" });
  const layout = answerLayout(node);
  layout.field("label").value = "";
  layout.collect();
  expect(node.props!.dyn).not.toHaveProperty("choice_look");
});

interface Inspector {
  select(node: LeadgenComponentNode): void;
  changes(): Array<{ path: string }>;
  collect(node: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
}

function openLook(entry: string, node: LeadgenComponentNode) {
  const document = miniDocument(engine.renderInspectorV2(ctx, { entries: [entry] }));
  const inspector: Inspector = runInNewContext(engine.inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: { addEventListener() {} } });
  inspector.select(node);
  const row = document.querySelector(`[data-insp-control="${entry}/style/look"]`)!;
  expect(row.closest("[data-insp-entry]")!.hidden).toBe(false);
  const picture = (label: string) => row.querySelectorAll("[data-insp-option]")
    .find(button => button.getAttribute("data-insp-option") === label)!;
  return { inspector, row, picture };
}

it.each([
  ["Stacked", "stacked"], ["Big cards", "big_cards"], ["Pills", "pills"],
])("picking the Yes/No picture %s writes one validated path", (label, stored) => {
  const node = withLayout(yesNo, { label: "hidden" });
  const { inspector, picture } = openLook("part-yes-no", node);
  const button = picture(label);
  button.click();
  expect(button.getAttribute("aria-pressed")).toBe("true");
  expect(inspector.changes().map(change => change.path)).toEqual([path]);
  const saved = inspector.collect(node);
  expect(saved.changed).toBe(true);
  expect(saved.record).toEqual(withLayout(yesNo, { label: "hidden", look: stored }));
  validateLook(saved.record, stored);
  if (stored !== "pills") expect(renderComponent(saved.record, defaultFunnelDesign)).toContain(`data-l2-look="${stored}"`);
});

it("recognises stored side_by_side and restores the default without losing a sibling setting", () => {
  const node = withLayout(yesNo, { look: "side_by_side", label: "hidden" });
  const { inspector, picture } = openLook("part-yes-no", node);
  const sideBySide = picture("Side by side");
  expect(sideBySide.getAttribute("aria-pressed")).toBe("true");
  expect(inspector.collect(node).changed).toBe(false);
  sideBySide.click();
  const saved = inspector.collect(node).record;
  expect(saved).toEqual(withLayout(yesNo, { label: "hidden" }));
  expect(validateSectionContent({ components: [saved] }).errors).toEqual([]);
  const html = renderComponent(saved, defaultFunnelDesign);
  // CR-S8-8 (CONTRACT §8 B4): an explicit side_by_side is now marked; otherwise identical.
  expect(html).toBe(renderComponent(node, defaultFunnelDesign).replace(' data-l2-look="side_by_side"', ""));
  const page = visiblePage(funnelChromeCss(defaultFunnelDesign), `<main data-funnel-design="default-funnel">${html}</main>`);
  const grid = page.visible.find(el => el.el.attrs.get("role") === "radiogroup")!;
  expect(grid.style.get("grid-template-columns")?.value).toBe("repeat(2, minmax(0, 1fr))");
  expect(spec.bindings[yesNoLook]).toMatchObject({ key: "K5a-13", path, absentOption: "Side by side", seed: "drawn" });
});

it("opens an unknown Yes/No look as Custom (kept) and leaves its JSON untouched", () => {
  const node = withLayout(yesNo, { look: "older_style" });
  const before = JSON.stringify(node);
  const { inspector, row } = openLook("part-yes-no", node);
  const kept = row.querySelector("[data-insp-custom-kept]")!;
  expect([kept.textContent, kept.disabled, kept.getAttribute("aria-pressed")]).toEqual(["Custom (kept)", true, "true"]);
  expect(inspector.changes()).toEqual([]);
  const saved = inspector.collect(node);
  expect(saved.changed).toBe(false);
  expect(JSON.stringify(saved.record)).toBe(before);
});

it("saves the default when Look was the last field and keeps a concurrent canvas edit on navigation", () => {
  const node = withLayout(yesNo, { look: "stacked" });
  const { inspector, picture } = openLook("part-yes-no", node);
  picture("Side by side").click();
  const saved = inspector.collect(node);
  expect(saved.changed).toBe(true);
  expect(saved.record).not.toHaveProperty("props.dyn.choice_look");
  expect(validateSectionContent({ components: [saved.record] }).errors).toEqual([]);

  node.props = { dyn: { choice_look: { look: "stacked", label: "hidden" } } };
  inspector.select({ ...yesNo, question_id: "q_other" });
  expect(node.props.dyn).toEqual({ choice_look: { label: "hidden" } });
});

// contract part-choice/style/look, WC-3: the bound Look shows a plain Buttons part as "Buttons".
it("opens a copied live Choice with Buttons selected and saves identical JSON", () => {
  const node = liveSections.flatMap(row => flattenComponents(JSON.parse(row.content_json).components))
    .find(part => part.type === "ButtonAnswerGroup" && !part.props?.dyn && !part.props?.choice_source)!;
  const before = JSON.stringify(node);
  const { inspector, row } = openLook("part-choice", node);
  expect(row.querySelectorAll("[data-insp-option]")).toHaveLength(6);
  expect(row.querySelectorAll('[aria-pressed="true"]').map(chip => chip.getAttribute("data-insp-option"))).toEqual(["Buttons"]);
  expect(inspector.changes()).toEqual([]);
  const saved = inspector.collect(node);
  expect(saved.changed).toBe(false);
  expect(JSON.stringify(saved.record)).toBe(before);
});

it("renders the stored Choice look as compact, left-aligned radio rows with theme padding", () => {
  const node = withLayout(choice, { look: "list_circles" });
  validateLook(node, "list_circles");
  const html = renderComponent(node, defaultFunnelDesign);
  expect(html).toContain('data-l2-look="list_circles"');
  const elements = parseDom(`<main data-funnel-design="default-funnel">${html}</main>`);
  const rows = elements.filter(el => el.attrs.get("role") === "radio");
  expect(rows.map(row => row.attrs.get("data-lg-choice"))).toEqual(["sitting", "walking"]);
  const chrome = funnelChromeCss(defaultFunnelDesign);
  const look = answerMediaPreviewCss([node]);
  for (const viewport of ["mobile", "desktop"] as const) {
    const themeRules = rulesFor(chrome, viewport);
    const rules = [...themeRules, ...rulesFor(look, viewport)];
    for (const row of rows) {
      const { own, pseudos } = computedLayers(rules, row, elements);
      expect(own.get("grid-column")?.value).toBe("1 / -1");
      // contract L5a-13, L3-INT6-1. The label and theme padding set the row height.
      expect(own.get("min-height")?.value).toBe("0");
      expect(own.get("padding")?.value).toBe(computedLayers(themeRules, row, elements).own.get("padding")!.value);
      expect(own.get("text-align")?.value).toBe("left");
      const circle = pseudos.get("::before");
      expect(circle?.get("content")?.value).toBe('""');
      expect(circle?.get("border-radius")?.value).toBe("50%");
    }
  }
});

it("seeds the drawn looks through the Studio Add part buttons and node factory", () => {
  const view: StudioSectionView = {
    public_id: null, section_name: "New", status: "draft", activity: "", vertical: "", headline_text: "",
    subheadline_text: null, continue_mode: "button", address_validation_enabled: false, content: { components: [] },
  };
  const entries = ["part-choice", "part-multi-select", "part-yes-no"];
  const renderPanels = engine.renderInspectorV2;
  vi.spyOn(engine, "renderInspectorV2").mockImplementationOnce(ctx => renderPanels(ctx, { entries }));
  const html = renderSectionStudio(view, {
    status: "ok", publishable: true, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0,
  }, "", false, 0, false, [], { ...ctx, live: false });
  const document = miniDocument(`<html><body>${html}<script id="lg-section-data" type="application/json">${JSON.stringify(view)}</script></body></html>`);
  equipPanel(document);
  // Mount the real Parts palette before Studio starts its asynchronous canvas preview.
  const firstPaint = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  expect(firstPaint).toBeGreaterThan(0);
  const collectSection: () => { content_json: string } = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, firstPaint) +
    "  mountStudioModule('add-part'); return collectSection; }());", {
    document, URLSearchParams, window: { location: { search: "?inspector=2" }, addEventListener() {} },
    setTimeout() {}, clearTimeout() {},
  });
  for (const entry of entries) {
    document.querySelector(`button[data-part-id="${entry}"]`)!.click();
  }
  const content: LeadgenSectionContent = JSON.parse(collectSection().content_json);
  expect(content.components.map(node => node.type)).toEqual(["ButtonAnswerGroup", "MultiChoiceCardGroup", "TwoButtonYesNo"]);
  validateLook(content.components[0]!, "list_circles");
  validateLook(content.components[1]!, "picture_right");
  const addedYesNo = content.components[2]!;
  expect(addedYesNo).not.toHaveProperty("props.dyn.choice_look.look");
  const row = document.querySelector(`[data-insp-control="${yesNoLook}"]`)!;
  expect(row.closest("[data-insp-entry]")!.hidden).toBe(false);
  expect(row.querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option")).toBe("Side by side");
  expect(validateSectionContent(content).errors).toEqual([]);
});
