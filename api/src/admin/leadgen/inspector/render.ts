import { escapeHtml } from "../../templates/layout";
import { SPEC_FILES } from "./spec";
import type { Binding, CatalogueControl, CatalogueEntry } from "./types";

function drawnText(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

function placeholder(hint: string | undefined): string {
  return hint === undefined ? "" : ` placeholder="${escapeHtml(hint)}"`;
}

function selectOptions(control: CatalogueControl, binding: Binding | undefined): string {
  const drawn = drawnText(control.drawn);
  const scalar = binding?.kind === "scalar" ? binding : undefined;
  const labels = new Set(scalar?.valueMap?.map(entry => entry.option));
  if (scalar?.absentOption !== undefined) labels.add(scalar.absentOption);
  if (labels.size === 0) labels.add(drawn);
  const selected = labels.has(drawn) ? drawn : scalar?.absentOption;
  return Array.from(labels, label => {
    const text = escapeHtml(label);
    return `<option value="${text}"${label === selected ? " selected" : ""}>${text}</option>`;
  }).join("");
}

function widgetPreview(control: CatalogueControl): string {
  if (control.t === "rule") {
    return `${escapeHtml(drawnText(control.drawn) || "Always")} <span class="form-help">Edit ›</span>`;
  }

  const drawn = control.drawn && typeof control.drawn === "object" ? control.drawn : {};
  const add = "add" in drawn && typeof drawn.add === "string" ? `<p class="form-help">${escapeHtml(drawn.add)}</p>` : "";
  if (control.t === "table") {
    const headers = (control.cols ?? []).map(col => `<th scope="col">${escapeHtml(col)}</th>`).join("");
    const rows = "rows" in drawn && Array.isArray(drawn.rows) ? drawn.rows : [];
    const body = rows.map(row => {
      const cells = Array.isArray(row) ? row.map(cell => `<td>${escapeHtml(drawnText(cell))}</td>`).join("") : "";
      return `<tr>${cells}</tr>`;
    }).join("");
    return `<table><thead><tr>${headers}</tr></thead><tbody>${body}</tbody></table>${add}`;
  }

  const items = "items" in drawn && Array.isArray(drawn.items) ? drawn.items : [];
  const list = items.map(item => {
    const values = Array.isArray(item) ? item : [item];
    return `<li>${values.map(value => escapeHtml(drawnText(value))).join(" ")}</li>`;
  }).join("");
  return `<ul>${list}</ul>${add}`;
}

function renderFieldBody(control: CatalogueControl, binding: Binding | undefined, disabled: string): string {
  const type = control.t;
  const needsSlot = type === "table" || type === "list" || type === "rule";
  if (binding?.kind === "widget" || needsSlot) {
    const widget = binding?.kind === "widget" ? escapeHtml(binding.widget) : "";
    const preview = binding?.kind === "widget" || binding?.kind === "link" ? "" : widgetPreview(control);
    return `<div data-insp-widget-slot="${widget}" data-insp-covers="${escapeHtml(control.id)}">${preview}</div>`;
  }
  if (binding?.kind === "link") return "";

  const label = escapeHtml(control.label);
  const input = `data-insp-input aria-label="${label}"${disabled}`;
  const drawn = drawnText(control.drawn);
  switch (type) {
    case "text": {
      const suffix = control.suffix ? ` <span class="form-help">${escapeHtml(control.suffix)}</span>` : "";
      return `<input class="form-input" type="text" ${input} value="${escapeHtml(drawn)}"${placeholder(control.placeholder)}>${suffix}`;
    }
    case "num": {
      // Number inputs discard words such as the catalogue's “No limit”. Show those as hints.
      const numeric = Number.isFinite(Number(drawn));
      const hint = control.placeholder ?? (numeric ? undefined : drawn);
      const unit = control.unit ? ` <span class="form-help">${escapeHtml(control.unit)}</span>` : "";
      return `<input class="form-input" type="number" ${input} step="any" value="${numeric ? escapeHtml(drawn) : ""}"${placeholder(hint)}>${unit}`;
    }
    case "area":
      return `<textarea class="form-input" ${input}${placeholder(control.placeholder)}>${escapeHtml(drawn)}</textarea>`;
    case "select":
    case "color":
      return `<select class="form-select" ${input}>${selectOptions(control, binding)}</select>`;
    case "toggle":
      return `<input type="checkbox" ${input}${control.drawn === true ? " checked" : ""}>`;
    case "chips":
    case "pics": {
      const buttons = (control.options ?? []).map(option => {
        const text = escapeHtml(option.label);
        return `<button type="button" data-insp-option="${text}" aria-pressed="false"${disabled}>${text}</button>`;
      }).join("");
      return `<div class="studio-segmented" role="group" aria-label="${label}">${buttons}</div>`;
    }
    case "btns":
      return (control.options ?? []).map(option => {
        const action = binding?.kind === "action" ? binding.action : option.label;
        return `<button type="button" data-insp-action="${escapeHtml(action)}"${disabled}>${escapeHtml(option.label)}</button>`;
      }).join("");
    case "group":
    case "note":
      return "";
  }
}

export function renderControl(control: CatalogueControl, binding: Binding | undefined): string {
  const id = escapeHtml(control.id);
  const label = escapeHtml(control.label);
  if (control.t === "note") return `<p class="form-help lg-insp-note">${label}</p>`;
  if (control.t === "group") {
    // Groups are structural. Resolve each child's own binding, including inside nested disclosures.
    const children = (control.items ?? []).map(child => {
      const spec = SPEC_FILES.find(file => Object.hasOwn(file.bindings, child.id));
      return renderControl(child, spec?.bindings[child.id]);
    }).join("");
    return `<details class="lg-insp-group" data-insp-group="${id}"><summary>${label}</summary>${children}</details>`;
  }

  const state = binding === undefined ? " data-insp-pending" : binding.kind === "readonly" ? " data-insp-readonly" : "";
  let caption = `<span class="form-label">${label}</span>`;
  if (binding?.kind === "link") {
    const href = escapeHtml(binding.to);
    if (control.label === "" && control.t === "btns") {
      // Some catalogue rows use only button captions.
      caption += (control.options ?? []).map(option => `<a href="${href}">${escapeHtml(option.label)} ›</a>`).join(" ");
    } else {
      caption = `<a href="${href}">${caption} ›</a>`;
    }
  }
  const body = renderFieldBody(control, binding, state ? " disabled" : "");
  return `<div class="form-group lg-inspector-field lg-insp-control" data-insp-control="${id}" data-insp-type="${escapeHtml(control.t)}"${state}>${caption}${body}</div>`;
}

export function renderTabStrip(entry: CatalogueEntry): string {
  if (entry.tabs.length < 2) return "";
  const buttons = entry.tabs.map((tab, index) => {
    const label = escapeHtml(tab);
    return `<button type="button" class="studio-tab" role="tab" data-insp-tab-btn="${label}" aria-selected="${index === 0}">${label}</button>`;
  }).join("");
  return `<div class="studio-tabs" role="tablist">${buttons}</div>`;
}
