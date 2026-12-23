import { afterEach, describe, expect, it, vi } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { renderControl, renderTabStrip } from "../src/admin/leadgen/inspector/render";
import * as specs from "../src/admin/leadgen/inspector/spec";
import type { Binding, CatalogueControl, CatalogueEntry } from "../src/admin/leadgen/inspector/types";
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
  "fn-board/name-and-activity/verticals": [],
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
    const node = nodes[index]!;
    const { id, t, label } = control;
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
    expect(node.querySelectorAll("span.form-label").map(el => el.textContent), id).toEqual([label]);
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
  // WI-10a: the Section view shows the design's Content, Timing and Show when. "Colours" stays as a fourth tab until P08 gives it a home.
  // WI-10b (S0 rows 708 and 709, prototype .segA): every part shows the same four tabs. The catalogue's "Action" tab is not drawn.
  const entry = source.id === "section-settings" ? { ...source, tabs: ["Content", "Timing", "Show when", "Colours"] }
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
