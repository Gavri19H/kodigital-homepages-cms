import { afterEach, describe, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { renderControl, renderTabStrip } from "../src/admin/leadgen/inspector/render";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { Binding, CatalogueControl, CatalogueEntry } from "../src/admin/leadgen/inspector/types";
import { VALUE_ANCHOR_SUFFIX } from "../src/admin/leadgen/inspector/value-fields";
import { parseHtml, type MiniNode } from "./helpers/mini-dom";

function flatten(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => [control, ...flatten(control.items ?? [])]);
}

const catalogueControls = CATALOGUE.flatMap(entry => flatten(entry.controls));
const byId = new Map(catalogueControls.map(control => [control.id, control]));

function fromCatalogue(id: string): CatalogueControl {
  const control = byId.get(id);
  if (!control) throw new Error(`Missing catalogue control ${id}`);
  return control;
}

const inputSelector = {
  text: 'input.form-input[type="text"]',
  num: 'input.form-input[type="number"]',
  area: "textarea.form-input",
  select: "select.form-select",
  color: "select.form-select",
  toggle: 'input[type="checkbox"]',
};

// W0 review M2: only fixed choices can be drawn before a record supplies these pickers.
const choicesWithoutRecord: Record<string, readonly string[]> = {
  "part-choice/action/only-after-these-answers": [],
  "part-picture-answers/action/only-after-these-answers": [],
  "part-multi-select/action/only-after-these-answers": [],
  "part-yes-no/action/only-after-these-answers": [],
  "part-dropdown/action/only-after-these-answers": ["Any answer"],
  "part-car/action/only-after-these-answers": ["Any make"],
  "part-plan-cards/content/picked-first": [],
  "part-plan-cards/content/most-popular": ["None"],
  "part-exit-offer/action/on-screens": [],
  "fn-popups/where-and-how-often/on-screens": [],
  "part-button/style/width": [],
  "fn-board/name/verticals": [],
  "fn-add-part/from-the-library/vertical": ["All"],
  "fn-ai-pictures/create/how-many": ["One picture", "One for each answer"],
  "scr-answer-offer-map/mapping/offers-on-this-section": [],
  "scr-event-plan/cell/only-on-these-screens": ["Any screen"],
  "scr-event-plan/cell/only-for-these-pop-ups": ["Any pop-up"],
  "scr-event-plan/cell/parts": ["Any part"],
  "scr-lead-offer/what-it-sends/last-test": ["Passed", "Failed", "Not tested"],
  "scr-traffic-split/who-goes-where/bucket/total": [],
  "fn-board/funnel/look": ["Theme ›", "Page frame ›"],
  "existing-funnels/when-you-save/save": ["Save changes", "Undo"],
  "fn-ai-pictures/create/btns-9": ["Create pictures", "Cancel"],
  "fn-ai-pictures/results/btns-2": ["Use all", "Redo this one", "Upload my own", "Pick from the library"],
  "scr-event-plan/copy/btns-4": ["Copy these cells", "Cancel"],
};

function checkPendingTree(nodes: readonly MiniNode[], controls: readonly CatalogueControl[]): void {
  // Hints are catalogue documentation. Every actual control still has a row.
  controls = controls.filter(control => control.t !== "note");
  expect(nodes).toHaveLength(controls.length);
  controls.forEach((control, index) => {
    let node = nodes[index]!;
    const { id, t, label } = control;
    // T157 uses the disclosure summary as the Parts label.
    const parts = id === "section-settings/order-and-timing/parts-in-order-drag-here-or-in-the-outline";
    if (parts) {
      expect([node.tagName, node.className, node.getAttribute("data-insp-group")]).toEqual(["DETAILS", "lg-insp-group", "section-settings/timing/parts"]);
      expect(node.children).toHaveLength(2);
      const [summary, field] = node.children;
      expect([summary?.tagName, summary?.textContent]).toEqual(["SUMMARY", label]);
      node = field!;
    }
    if (t === "note") throw new Error("Unexpected catalogue note " + id);
    if (t === "group") {
      const [summary, ...children] = node.children;
      expect([node.tagName, node.className, node.getAttribute("data-insp-group")], id).toEqual(["DETAILS", "lg-insp-group", id]);
      expect([summary?.tagName, summary?.textContent], id).toEqual(["SUMMARY", label]);
      checkPendingTree(children, control.items ?? []);
      return;
    }

    expect([node.tagName, node.className, node.getAttribute("data-insp-control"), node.getAttribute("data-insp-type")], id)
      .toEqual(["DIV", "form-group lg-inspector-field lg-insp-control", id, t]);
    expect(node.querySelectorAll("span.form-label").map(el => el.textContent), id).toEqual(parts ? [] : [label]);
    expect(node.hasAttribute("data-insp-pending"), id).toBe(true);
    expect(node.hasAttribute("data-insp-readonly"), id).toBe(false);
    expect(node.textContent, id).toContain("Not available yet"); // W0 review M2

    if (t === "chips" || t === "pics" || t === "btns") {
      const buttons = node.querySelectorAll("button");
      const labels = choicesWithoutRecord[id] ?? (control.options ?? []).map(option => option.label); // W0 review M2
      // W0 review M5: a picture can contain a glyph or sample text in its decorative drawing.
      expect(buttons.map(button => t === "pics" ? button.getAttribute("aria-label") : button.textContent), id).toEqual(labels);
      expect(buttons.every(button => button.getAttribute("type") === "button" && button.hasAttribute("disabled")), id).toBe(true);
      if (t === "btns") {
        expect(buttons.map(button => button.getAttribute("data-insp-action")), id).toEqual(labels);
      } else {
        const group = node.querySelector('div.studio-segmented[role="group"]');
        expect(group?.children.length, id).toBe(labels.length);
        expect(buttons.every(button => button.parentNode === group && button.getAttribute("aria-pressed") === "false"), id).toBe(true);
        expect(buttons.map(button => button.getAttribute("data-insp-option")), id).toEqual(labels);
      }
      return;
    }
    if (t === "table" || t === "list" || t === "rule") {
      const slot = node.querySelector('div[data-insp-widget-slot=""]');
      expect(slot?.getAttribute("data-insp-covers"), id).toBe(id);
      expect(slot?.querySelectorAll("input, textarea, select, button, a"), id).toHaveLength(0);
      if (t === "table") {
        // W0 review M2: the columns after Answer depend on the section's actual offers.
        const columns = id === "part-answers-table/action/where-each-answer-goes" ? ["Answer"] : control.cols;
        expect(slot!.querySelectorAll("th").map(header => header.textContent), id).toEqual(columns ?? []);
      }
      return;
    }

    const input = node.querySelector(`${inputSelector[t]}[data-insp-input][disabled]`);
    expect(input, id).toBeTruthy();
    if (t === "select" || t === "color") {
      // W0 review M2: a pending selector has no record value or sample choices.
      expect(input!.value, id).toBe("");
      expect(input!.querySelectorAll("option").map(option => option.value).filter(Boolean), id).toEqual([]);
    } else if (t === "toggle") {
      expect(input!.checked, id).toBe(false); // W0 review M2
    } else if (t === "text" || t === "area" || t === "num") {
      expect(input!.value, id).toBe(""); // W0 review M2
      expect(input!.getAttribute("placeholder"), id).toBeNull(); // W0 review M2
    }
  });
}

function checkTabs(source: CatalogueEntry): void {
  const html = renderTabStrip(source);
  // The section's colours now live in Content.
  // WI-10b (S0 rows 708 and 709, prototype .segA): every part shows the same four tabs. The catalogue's "Action" tab is not drawn.
  const entry = source.id === "section-settings" ? { ...source, tabs: ["Content", "Timing", "Show when"] }
    : source.id === "fn-publish" ? { ...source, tabs: source.tabs.filter(tab => tab !== "Per site") } // Launch 4cee1a05b
    : source.id === "scr-funnel-offer-rules" ? { ...source, tabs: ["Rules"] }
    : source.kind === "part" ? { ...source, tabs: ["Content", "Style", "Animation", "Show when"] } : source;
  if (entry.tabs.length < 2) {
    expect(html).toBe("");
    return;
  }
  const strip = parseHtml(html).querySelector('div.studio-tabs[role="tablist"]');
  expect(strip?.children.length).toBe(entry.tabs.length);
  const tabs = strip!.querySelectorAll('button.studio-tab[type="button"][role="tab"]');
  expect(tabs.map(tab => [tab.textContent, tab.getAttribute("data-insp-tab-btn"), tab.getAttribute("aria-selected")]))
    .toEqual(entry.tabs.map((tab, index) => [tab, tab, index === 0 ? "true" : "false"]));
}

afterEach(() => { vi.restoreAllMocks(); });

/** The open rows of Content, top to bottom, by the last word of their id. The order is the prototype's (studio-prototype.html, var I), with the
 *  rows it draws and the Studio has. The prototype has no panel for Multi-select: it keeps the catalogue's order, with "Saves to" first and what
 *  happens after an answer right under the answers, as in the prototype's Picture cards. */
const TEXT_ROWS = ["values-from-answers", "role", "highlight-words", "linked-words", "shorten-long-text"];
const CONTENT_ORDER: [string, string[]][] = [
  ["part-text", ["text", ...TEXT_ROWS]],
  ["part-headline", ["headline", "values-from-answers", "highlight-words"]],
  ["part-subheadline", ["subheadline", "values-from-answers", "highlight-words"]],
  ["part-picture-answers", ["save-the-answer-as", "answers", "after-an-answer", "message-per-answer", "wait-before-moving-on"]],
  ["part-bars-chart", ["bars-1-to-8", "value-shown"]],
  ["part-slides", ["slides", "continue-goes-through-the-slides-first"]],
  ["part-card", ["parts-inside", "show-at-most"]],
  ["part-rating", ["stars", "score", "avatar-shows", "value"]],
  ["part-sticky", ["parts-inside"]],
  ["part-button", ["label", "on-tap", "settings-for-the-chosen-action"]],
  ["part-line-chart", ["starts-at", "ends-at", "runs-across", "to-date", "labels-on-the-points"]],
  ["part-picture", ["show", "picture"]],
  ["part-foldout", ["items", "first-item-starts-open", "only-one-open-at-a-time"]],
  ["part-checkout", ["offer-from", "warnings-on-this-part", "show", "order-summary", "payment-methods", "guarantee-and-legal", "buttons-and-labels-9",
    "card-and-bank-problems-7", "loading-problems-9", "account-problems-8", "plan-and-price-problems-9", "busy-please-wait-10", "paypro-9"]],
  ["part-plan-cards", ["offer-from", "warnings-on-this-part", "picked-first", "price-shown", "discount-while-a-timer-runs"]],
  ["part-addon-offer", ["offer-from"]],
  ["part-multi-select", ["save-the-answer-as", "question-label", "answers", "when-picked-set", "after-an-answer", "message-after-an-answer", "least-picks", "most-picks",
    "if-the-answer-is-wrong-too-few-picked-say", "pre-picked-answers", "help-line-under-the-answers", "answer-order",
    "keep-only-this-answer-answers-and-other-last-when-shuffled", "units-for-these-answers", "values-from-answers"]],
  // No panel in the prototype either, so the same rule as Multi-select. A part without a list of answers has what happens after an answer before
  // its first closed group (S0, REQUESTS lines 2099, 2287, 2523 and 2548). Written with the product's code known: these rows lock the order,
  // they do not prove that it is the right one.
  ["part-choice", ["save-the-answer-as", "question-label", "answers", "when-picked-set", "after-an-answer", "message-after-an-answer", "wait-before-moving-on", "answer-type",
    "answers-come-from", "help-line-under-the-answers", "answer-order", "keep-only-this-answer-answers-and-other-last-when-shuffled",
    "add-an-other-answer-that-opens-a-longer-list", "other-label", "other-list-1-50-answers", "pre-picked-answer", "units-for-these-answers",
    "values-from-answers"]],
  ["part-yes-no", ["save-the-answer-as", "question-label", "yes-label", "no-label", "icon-on-each-answer", "icon-for-yes-icon-for-no", "icon-place", "saved-as",
    "pre-picked-answer", "help-line", "values-from-answers", "when-picked-set", "after-an-answer", "message-after-an-answer", "wait-before-moving-on"]],
  ["part-dropdown", ["save-the-answer-as", "question-label", "placeholder", "answers", "when-picked-set", "after-an-answer", "message-after-an-answer",
    "wait-before-moving-on", "fill-answers-from-a-number-range", "search-inside-the-list", "answers-come-from", "pre-picked-answer", "help-line"]],
  ["part-number", ["save-the-answer-as", "kind-of-answer", "question-label", "placeholder", "help-line-under-the-box", "lowest", "highest", "step",
    "if-the-answer-is-wrong-say", "after-the-answer", "message-after-the-answer", "units", "live-line-under-the-answer", "icon-in-the-box",
    "screen-reader-label", "values-from-answers"]],
  ["part-slider", ["save-the-answer-as", "question-label", "lowest", "highest", "step", "starts-at", "label-at-the-low-end", "label-at-the-high-end",
    "show-a-currency-sign-before-the-number", "number-format", "help-line", "after-the-answer", "message-after-the-answer"]],
  ["part-date", ["save-the-answer-as", "kind-of-answer", "question-label", "placeholder", "help-line-under-the-box", "default-date-from-today",
    "earliest-date", "latest-date", "if-the-date-is-outside-the-limits-say", "add-a-no-specific-date-answer", "its-label", "after-the-answer",
    "message-after-the-answer", "live-line-under-the-date", "icon-in-the-box", "values-from-answers"]],
  ["part-email", ["save-the-answer-as", "kind-of-answer", "question-label", "placeholder", "help-line-under-the-box", "icon-in-the-box",
    "if-the-answer-is-wrong-say", "suggest-a-fix-for-common-typos-gmial-com-gmail-com", "emails-that-are-never-accepted",
    "if-this-email-already-has-an-app-account", "personal-data-store-it-scrambled-hashed", "values-from-answers", "after-the-answer",
    "message-after-the-answer"]],
  ["part-phone", ["save-the-answer-as", "kind-of-answer", "question-label", "placeholder", "help-line-under-the-box", "icon-in-the-box",
    "if-the-answer-is-wrong-say", "typing-pattern", "custom-pattern", "after-the-answer", "message-after-the-answer", "country",
    "personal-data-store-it-scrambled-hashed"]],
  ["part-name", ["save-the-answer-as", "boxes", "after-the-answer", "message-after-the-answer", "first-name", "last-name", "if-a-name-is-missing-say",
    "letters-only-the-cms-letters-rule", "personal-data-store-it-scrambled-hashed"]],
  ["part-address", ["save-the-answer-as", "kind-of-answer", "question-label", "placeholder", "icon-in-the-box", "lookup-service", "boxes",
    "address-boxes-drag-to-reorder", "message-when-a-box-is-wrong", "personal-data-store-it-scrambled-hashed", "after-the-answer", "message-after-the-answer"]],
  ["part-zip", ["save-the-answer-as", "kind-of-answer", "question-label", "placeholder", "help-line-under-the-box", "icon-in-the-box",
    "if-the-answer-is-wrong-say", "show-the-town-under-the-box", "after-the-answer", "message-after-the-answer"]],
  ["part-free-text", ["save-the-answer-as", "kind-of-answer", "question-label", "placeholder", "help-line-under-the-box", "icon-in-the-box",
    "if-the-answer-is-wrong-say", "box-size", "longest-answer", "allowed", "custom-rule", "after-the-answer", "message-after-the-answer",
    "hide-what-the-visitor-types-passwords", "personal-data-store-it-scrambled-hashed"]],
  ["part-amount", ["save-the-answer-as", "kind-of-answer", "question-label", "placeholder", "help-line-under-the-box", "icon-in-the-box",
    "if-the-answer-is-wrong-say", "currency-sign", "lowest", "highest", "show-thousands-separators-while-typing", "after-the-answer",
    "message-after-the-answer"]],
  ["part-car", ["save-the-answer-as", "answers-come-from", "this-question-asks-for", "the-make-comes-from", "the-year-comes-from",
    "featured-makes-shown-first-required", "show-the-newest-years-as-cards", "other-card-label", "after-an-answer", "message-after-an-answer",
    "wait-before-moving-on", "try-it"]],
  ["part-tick-box", ["save-the-answer-as", "question-label", "text-next-to-the-box", "linked-words", "after-the-answer", "message-after-the-answer"]],
  ["part-answers-table", ["answers", "answer-details-open-a-row", "row-tools", "locked-values"]],
  ["part-question-group", ["save-the-answer-as", "questions-in-this-group", "per-question", "show-how-many-when", "after-the-answer",
    "message-after-the-answer"]],
  ["part-contact", ["boxes-in-this-group", "group-tools"]],
  ["part-highlight", ["number", "the-number", "or-a-value", "written-as", "before-the-number", "after-the-number", "label", "small-line", "several-stats",
    "tiles-under-the-number"]],
  ["part-beforeafter", ["left-picture-before", "right-picture-after", "left-label", "left-caption", "right-label", "right-caption", "values-from-answers",
    "left-chips-up-to-3", "right-chips-up-to-3", "rows-under-the-pictures", "descriptions-for-screen-readers"]],
  ["part-table", ["column-headings", "rows", "values-from-answers"]],
  ["part-divider", ["kind", "word-in-the-middle-of-the-line"]],
  ["part-iconlist", ["items", "icon-for-every-item", "show-at-most"]],
  ["part-trust", ["role", "text", "show", "badges", "title-above-the-logos", "logos"]],
  ["part-legal", ["text", "links-in-the-text", "pop-up-text-for-partners", "values-from-answers"]],
  ["part-group", ["parts-inside", "show-the-parts-as", "show-at-most", "settings-for-the-chosen-way"]],
  ["part-columns", ["left-column", "right-column", "show-the-parts-as", "show-at-most", "settings-for-the-chosen-way"]],
  ["part-grid", ["parts-inside", "show-the-parts-as", "show-at-most", "settings-for-the-chosen-way"]],
  ["part-older", ["still-editable-on-four-older-types", "older-types-and-what-each-holds", "btns-4"]],
  ["part-loading-steps", ["steps-one-per-line-an-emoji-at-the-start-becomes-the-icon", "words-under-the-steps", "accessibility"]],
  ["part-ring-loader", ["fills", "value-it-fills-to-when-to-a-value", "in-the-middle", "above-the-number", "word-under-the-number", "line-under-the-ring",
    "changing-messages-under-it-up-to-8", "values-from-answers", "accessibility"]],
  ["part-cycle", ["words-in-the-loop-3-to-8", "word-in-the-middle", "accessibility"]],
  ["part-scale", ["title", "show-the-title-on-the-page", "value", "lowest", "highest", "zones-2-to-6", "you-label", "reference-mark",
    "numbers-under-the-zone-edges", "message-for-the-visitor-s-zone", "values-from-answers", "accessibility"]],
  ["part-reviews", ["reviews", "each-review-also-has", "saved-reviews", "show-at-most", "order"]],
  ["part-timer", ["timer-from-funnel-values", "btns-2", "words-before", "show", "words-under-the-digits", "values-from-answers"]],
  ["part-in-page-progress", ["steps", "step-names-for-this-part", "current-step", "step", "text-under-each-step-steps-down-the-page"]],
  ["part-answer-toast", ["after-an-answer-to", "message-for-each-answer", "values-from-answers"]],
  // "After reveal" stands open at the end, as the prototype draws it; the price list and the pop-up belong to its choices.
  ["part-scratch", ["under-the-cover", "hidden-text", "cover", "text-on-the-cover", "values-from-answers", "when-revealed", "price-list", "pop-up"]],
  ["part-popup", ["question", "answers", "after-an-answer", "save-the-answer-as", "other-parts-in-the-pop-up", "values-from-answers"]],
  ["part-plan-stages", ["stages", "a-small-bar-fills-by-stage-25-50", "values-from-answers"]],
  ["part-story", ["slides", "values-from-answers"]],
  ["part-exit-offer", ["small-line-on-top", "headline", "when-an-answer-is-empty-show", "show-the-old-and-new-price-of-the-picked-plan", "claim-button",
    "decline-text", "price-list-claim-applies", "offers-in-the-split-without-this-price-list"]],
  ["part-create-account", ["fields", "shortest-password", "password-hint", "terms-line", "terms-must-be-ticked", "button-text", "messages-6"]],
  ["part-get-app", ["iphone-link", "android-link", "other-devices-link", "buttons-shown", "app-store-rating", "google-play-rating", "open-the-app-link-text"]],
];
const rowId = (row: MiniNode) => row.getAttribute("data-insp-control") ?? row.getAttribute("data-insp-group")!;
/** Every row and group of one tab as [the group it stands in, its id], top to bottom. The page's hidden anchor for value buttons is no row. */
function panelRows(id: string, tab: string): [string, string][] {
  const panel = parseHtml(renderInspectorV2({ quoteId: null, sectionPublicId: null, live: true }, { entries: [id] }));
  return panel.querySelectorAll("[data-insp-control], [data-insp-group]")
    .filter(row => rowId(row).startsWith(id + "/") && !rowId(row).endsWith(VALUE_ANCHOR_SUFFIX) && row.closest("[data-insp-tab]")?.getAttribute("data-insp-tab") === tab)
    .map(row => { const group = (row.parentNode as MiniNode).closest("[data-insp-group]"); return [group ? rowId(group) : "", rowId(row)]; });
}

describe("catalogue inspector renderer", () => {
  it("covers all 101 entries and all 14 catalogue kinds", () => {
    expect(CATALOGUE).toHaveLength(101);
    expect(new Set(catalogueControls.map(control => control.t))).toEqual(new Set([
      "text", "area", "select", "num", "chips", "pics", "toggle", "color", "table", "list", "btns", "rule", "group", "note",
    ]));
  });

  it.each(CATALOGUE)("renders the tabs and pending controls of $id in catalogue order", entry => {
    vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([]);
    checkTabs(entry);
    for (const tab of entry.tabs) {
      const controls = entry.controls.filter(control => control.tab === tab);
      const html = controls.map(control => renderControl(control, undefined)).join("");
      const dom = parseHtml(html);
      checkPendingTree(dom.children, controls);
      // W0 review M5: the catalogue supplies inline styles inside its artwork.
      expect(dom.querySelector("script, style, .lg-insp-note")).toBeNull();
      for (const element of dom.querySelectorAll("[style]")) {
        expect(element.closest('[data-insp-type="pics"], [data-insp-type="color"]')).not.toBeNull();
      }
    }
  });

  it.each(CONTENT_ORDER)("Content of %s has its open rows in the design's order and the rest in one group after them", (id, rows) => {
    const content = panelRows(id, "Content");
    const movable = id === "part-plan-cards" ? "plans-shown" : id === "part-addon-offer" ? "visitor-picks" : undefined;
    const field = movable && id + "/content/" + movable;
    if (field) {
      const groups = content.filter(([, row]) => row === field).map(([group]) => group);
      expect(groups).toHaveLength(1);
      expect(["", id + "/content/after"]).toContain(groups[0]);
    }
    expect(content.filter(([group, row]) => !group && row !== field).map(([, row]) => row.slice(row.lastIndexOf("/") + 1))).toEqual([...rows, "after"]);
  });

  it("every other row of Multi-select keeps the catalogue's order", () => {
    const id = "part-multi-select", entry = CATALOGUE.find(item => item.id === id)!;
    const flat = (list: readonly CatalogueControl[]): string[] => list.flatMap(item => item.t === "note" ? [] : [item.id, ...flat(item.items ?? [])]);
    for (const tab of ["Style", "Animation"]) {
      const ids = flat(entry.controls.filter(control => control.tab === tab));
      expect(ids.length, tab).toBeGreaterThan(1);
      expect(panelRows(id, tab).map(([, row]) => row), tab).toEqual(ids);
    }
    expect(panelRows(id, "Show when").map(([, row]) => row)).toEqual([id + "/action/show-when", id + "/action/must-be-answered-only-when"]);
    expect(panelRows(id, "Content").filter(([group]) => group === id + "/content/after").map(([, row]) => row)).toEqual([
      ...["name-in-reports", "must-be-answered", "if-it-is-not-answered-say", "where-the-answer-goes", "pop-up-to-open", "only-after-these-answers", "then-go-to"]
        .map(row => id + "/action/" + row), id + "/content/advanced"]);
  });

  it("uses each field's own binding, including inside a catalogue group", () => {
    const entry = CATALOGUE.find(item => item.id === "part-button")!;
    const scalar = fromCatalogue("part-button/action/on-tap");
    const widget = fromCatalogue("part-button/style/more-style/height");
    const readOnly = fromCatalogue("part-button/content/advanced/part-id");
    const action = fromCatalogue("part-button/style/more-style/fine-tune-position-up-to-48-px-each-way");
    const link = fromCatalogue("part-button/action/settings-for-the-chosen-action/screen");
    const to = "/admin/leadgen?screen=41&view=edit";
    const bindings: Record<string, Binding> = {
      [scalar.id]: {
        kind: "scalar", owner: "part", path: "props.action", key: "existing:props.action",
        valueMap: [{ option: "Go to the next screen", stored: "next" }, { option: "Open a link", stored: "link" }],
        absentOption: "Funnel default",
      },
      [widget.id]: { kind: "widget", widget: "advanced", covers: [widget.id], owns: ["props"] },
      [readOnly.id]: { kind: "readonly", source: "computed", describe: "question_id" },
      [action.id]: { kind: "action", action: "nudge" },
      [link.id]: { kind: "link", to },
    };
    vi.spyOn(specs, "SPEC_FILES", "get").mockReturnValue([{ entries: [entry.id], lane: "1", bindings, pending: [] }]);
    const render = () => entry.controls.map(c => renderControl(c, bindings[c.id])).join("");
    const html = render();
    expect(render()).toBe(html);
    const dom = parseHtml(html);
    const field = (c: CatalogueControl) => dom.querySelector(`[data-insp-control="${c.id}"]`)!;
    for (const c of [scalar, widget, readOnly, action, link]) {
      expect(field(c).hasAttribute("data-insp-pending"), c.id).toBe(false);
      expect(field(c).querySelector(".form-label")?.textContent, c.id).toBe(c.label);
    }
    const select = field(scalar).querySelector("select[data-insp-input]")!;
    expect(select.hasAttribute("disabled")).toBe(false);
    const labels = ["Go to the next screen", "Open a link", "Funnel default"];
    expect(select.querySelectorAll("option").map(option => [option.textContent, option.value])).toEqual(labels.map(l => [l, l]));
    expect(field(widget).querySelector('[data-insp-widget-slot="advanced"]')?.getAttribute("data-insp-covers")).toBe(widget.id);
    expect(field(widget).querySelector("button, input, select")).toBeNull();
    expect(field(readOnly).hasAttribute("data-insp-readonly")).toBe(true);
    expect(field(readOnly).querySelector("input[disabled]")?.value).toBe(""); // W0 review M2
    expect(field(readOnly).textContent).toContain(readOnly.suffix);
    const actions = field(action).querySelectorAll('button[data-insp-action="nudge"]');
    expect(actions.map(button => button.textContent)).toEqual(action.options!.map(option => option.label));
    expect(actions.every(button => !button.hasAttribute("disabled"))).toBe(true);
    expect(field(link).querySelector("a")?.getAttribute("href")).toBe(to);
    expect(field(link).querySelector("a")?.textContent).toBe(`${link.label} ›`);
    expect(field(fromCatalogue("part-button/style/more-style/shadow")).hasAttribute("data-insp-pending")).toBe(true);
  });

  it("keeps each button caption on link rows with an empty field label", () => {
    const row = catalogueControls.find(c => c.t === "btns" && c.label === "")!;
    const to = "/admin/leadgen";
    const dom = parseHtml(renderControl(row, { kind: "link", to }));
    expect(dom.querySelector(".form-label")?.textContent).toBe("");
    expect(dom.querySelectorAll("a").map(link => [link.textContent, link.getAttribute("href")]))
      .toEqual(row.options!.map(option => [`${option.label} ›`, to]));
  });

  it("keeps pending tables, lists and rules empty until they have a binding", () => {
    const table = fromCatalogue("part-choice/content/answers");
    const doc = parseHtml(renderControl(table, undefined));
    expect(doc.querySelectorAll("th").map(th => th.textContent)).toEqual(table.cols);
    expect(doc.querySelectorAll("tbody tr")).toHaveLength(0); // W0 review M2
    expect(doc.textContent).toBe(table.label + table.cols!.join("") + "Not available yet"); // W0 review M2

    for (const id of ["part-choice/content/other-list-1-50-answers", "part-choice/content/units-for-these-answers/countries-that-start-in-the-second-unit"]) {
      const list = fromCatalogue(id);
      const listDom = parseHtml(renderControl(list, undefined));
      expect(listDom.querySelectorAll("li")).toHaveLength(0); // W0 review M2
      expect(listDom.textContent).toBe(list.label + "Not available yet"); // W0 review M2
    }
    const rule = fromCatalogue("part-button/action/show-when");
    const filled = catalogueControls.find(c => c.t === "rule" && c.drawn)!;
    for (const pending of [rule, filled]) {
      // W0 review M2: an unavailable rule has no displayed condition or edit action.
      expect(parseHtml(renderControl(pending, undefined)).textContent).toBe(pending.label + "Not available yet");
    }

    const bound = parseHtml(renderControl(table, { kind: "widget", widget: "answers-table", covers: [table.id], owns: ["props.answers"] }));
    expect(bound.querySelector('[data-insp-widget-slot="answers-table"]')?.textContent).toBe("");
  });

  it("keeps a pending number's units but leaves its value and sample hint empty", () => {
    const wait = fromCatalogue("part-button/animation/extra-wait-before-it-starts");
    const waitDom = parseHtml(renderControl(wait, undefined));
    expect(waitDom.querySelector("input")?.value).toBe(""); // W0 review M2
    expect(waitDom.querySelector(".form-help")?.textContent).toBe(wait.unit);
    const limit = fromCatalogue("part-multi-select/content/most-picks");
    const hint = parseHtml(renderControl(limit, undefined)).querySelector('input[type="number"]')!;
    expect(hint.value).toBe("");
    expect(hint.getAttribute("placeholder")).toBeNull(); // W0 review M2
  });

  it("escapes catalogue text and attribute values in controls and tabs", () => {
    const label = `A <small> & "B's"`;
    const source = fromCatalogue("part-button/content/label");
    // W0 review M2: check escaping on a bound input, where the hint is visible.
    const html = renderControl({ ...source, id: label, label, drawn: label, suffix: label, placeholder: label },
      { kind: "scalar", owner: "part", path: "props.label", key: "existing:props.label" });
    expect(html).toContain("A &lt;small&gt; &amp; &quot;B&#39;s&quot;");
    const dom = parseHtml(html);
    expect(dom.querySelector("small")).toBeNull();
    expect(dom.querySelector("[data-insp-control]")?.getAttribute("data-insp-control")).toBe(label);
    expect(dom.querySelector(".form-label")?.textContent).toBe(label);
    expect(dom.querySelector("input")?.value).toBe(""); // W0 review M2
    expect(dom.querySelector("input")?.getAttribute("placeholder")).toBe(label);
    expect(dom.querySelector(".form-help")?.textContent).toBe(label);

    const choice = { ...fromCatalogue("part-button/content/icon"), options: [{ label, isNew: true }] };
    const option = parseHtml(renderControl(choice, undefined)).querySelector("button")!;
    expect([option.textContent, option.getAttribute("data-insp-option")]).toEqual([label, label]);
    const to = `/admin/leadgen?name="A&B"`;
    expect(parseHtml(renderControl(source, { kind: "link", to })).querySelector("a")?.getAttribute("href")).toBe(to);
    // WI-10b: a part's tab names are fixed, so a screen's panel carries the catalogue's own names here.
    const entry = { ...CATALOGUE.find(item => item.kind === "screen" && item.id !== "section-settings")!, tabs: [label, "Second"] };
    expect(renderTabStrip(entry)).toBe(renderTabStrip({ ...entry }));
    checkTabs(entry);
    expect(parseHtml(renderTabStrip(entry)).querySelector("small")).toBeNull();
  });
});
