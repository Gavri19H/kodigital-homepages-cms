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

function checkPendingTree(nodes: readonly MiniNode[], controls: readonly CatalogueControl[]): void {
  expect(nodes).toHaveLength(controls.length);
  controls.forEach((control, index) => {
    const node = nodes[index]!;
    const { id, t, label } = control;
    if (t === "note") {
      expect([node.tagName, node.className, node.textContent], id).toEqual(["P", "form-help lg-insp-note", label]);
      return;
    }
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

    if (t === "chips" || t === "pics" || t === "btns") {
      const buttons = node.querySelectorAll("button");
      const labels = (control.options ?? []).map(option => option.label);
      expect(buttons.map(button => button.textContent), id).toEqual(labels);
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
      return;
    }

    const input = node.querySelector(`${inputSelector[t]}[data-insp-input][disabled]`);
    expect(input, id).toBeTruthy();
    if (t === "select" || t === "color") {
      expect(input!.querySelectorAll("option").map(option => option.value), id).toEqual([control.drawn]);
    } else if (t === "toggle") {
      expect(input!.checked, id).toBe(control.drawn);
    } else if (t === "text" || t === "area") {
      expect(input!.value, id).toBe(control.drawn ?? "");
      expect(input!.getAttribute("placeholder"), id).toBe(control.placeholder ?? null);
    }
  });
}

function checkTabs(entry: CatalogueEntry): void {
  const html = renderTabStrip(entry);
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
      expect(dom.querySelector("script, style, [style]")).toBeNull();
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
    expect(field(readOnly).querySelector("input[disabled]")?.value).toBe(readOnly.drawn);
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

  it("shows the catalogue's rows, list items, add text and rule until the widget supplies its editor", () => {
    const table = fromCatalogue("part-choice/content/answers");
    const drawn = table.drawn as { rows: string[][]; add: string };
    const doc = parseHtml(renderControl(table, undefined));
    expect(doc.querySelectorAll("th").map(th => th.textContent)).toEqual(table.cols);
    expect(doc.querySelectorAll("tbody tr").map(tr => tr.children.map(td => td.textContent))).toEqual(drawn.rows);
    expect(doc.querySelector(".form-help")?.textContent).toBe(drawn.add);

    for (const id of ["part-choice/content/other-list-1-50-answers", "part-choice/content/units-for-these-answers/countries-that-start-in-the-second-unit"]) {
      const list = fromCatalogue(id);
      const data = list.drawn as { items: (string | string[])[]; add: string };
      const listDom = parseHtml(renderControl(list, undefined));
      expect(listDom.querySelectorAll("li").map(item => item.textContent))
        .toEqual(data.items.map(item => Array.isArray(item) ? item.join(" ") : item));
      expect(listDom.querySelector(".form-help")?.textContent).toBe(data.add);
    }
    const rule = fromCatalogue("part-button/action/show-when");
    expect(parseHtml(renderControl(rule, undefined)).querySelector("[data-insp-widget-slot]")?.textContent).toBe("Always Edit ›");
    const filled = catalogueControls.find(c => c.t === "rule" && c.drawn)!;
    expect(parseHtml(renderControl(filled, undefined)).querySelector("[data-insp-widget-slot]")?.textContent).toBe(`${filled.drawn} Edit ›`);

    const bound = parseHtml(renderControl(table, { kind: "widget", widget: "answers-table", covers: [table.id], owns: ["props.answers"] }));
    expect(bound.querySelector('[data-insp-widget-slot="answers-table"]')?.textContent).toBe("");
  });

  it("keeps numeric values and units visible, including catalogue word hints", () => {
    const wait = fromCatalogue("part-button/animation/extra-wait-before-it-starts");
    const waitDom = parseHtml(renderControl(wait, undefined));
    expect(waitDom.querySelector("input")?.value).toBe(String(wait.drawn));
    expect(waitDom.querySelector(".form-help")?.textContent).toBe(wait.unit);
    const limit = fromCatalogue("part-multi-select/content/most-picks");
    const hint = parseHtml(renderControl(limit, undefined)).querySelector('input[type="number"]')!;
    expect(hint.value).toBe("");
    expect(hint.getAttribute("placeholder")).toBe(limit.drawn);
  });

  it("escapes catalogue text and attribute values in controls and tabs", () => {
    const label = `A <small> & "B's"`;
    const source = fromCatalogue("part-button/content/label");
    const html = renderControl({ ...source, id: label, label, drawn: label, suffix: label, placeholder: label }, undefined);
    expect(html).toContain("A &lt;small&gt; &amp; &quot;B&#39;s&quot;");
    const dom = parseHtml(html);
    expect(dom.querySelector("small")).toBeNull();
    expect(dom.querySelector("[data-insp-control]")?.getAttribute("data-insp-control")).toBe(label);
    expect(dom.querySelector(".form-label")?.textContent).toBe(label);
    expect(dom.querySelector("input")?.value).toBe(label);
    expect(dom.querySelector("input")?.getAttribute("placeholder")).toBe(label);
    expect(dom.querySelector(".form-help")?.textContent).toBe(label);

    const choice = { ...fromCatalogue("part-button/content/icon"), options: [{ label, isNew: true }] };
    const option = parseHtml(renderControl(choice, undefined)).querySelector("button")!;
    expect([option.textContent, option.getAttribute("data-insp-option")]).toEqual([label, label]);
    const to = `/admin/leadgen?name="A&B"`;
    expect(parseHtml(renderControl(source, { kind: "link", to })).querySelector("a")?.getAttribute("href")).toBe(to);
    const entry = { ...CATALOGUE[0]!, tabs: [label, "Second"] };
    expect(renderTabStrip(entry)).toBe(renderTabStrip({ ...entry }));
    checkTabs(entry);
    expect(parseHtml(renderTabStrip(entry)).querySelector("small")).toBeNull();
  });
});
