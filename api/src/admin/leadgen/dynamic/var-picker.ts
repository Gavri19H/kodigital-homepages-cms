import { isPublicId } from "../../../leadgen/ids";
import { SPAN_TOKEN_RE } from "../../../public/leadgen/dynamic/shared/variables";
import { escapeHtml } from "../../templates/layout";

const dialogId = "lg-dyn-var-picker";

// A lane can pass a quote ID directly or a lane-authored JS expression that
// reads its current quote on click. Operator-authored values belong in data.
export function renderVarPickerButton(targetInputId: string, quoteIdExpr?: string): string {
  let quote = "";
  if (quoteIdExpr) {
    quote = isPublicId("quote", quoteIdExpr) || /^\d+$/.test(quoteIdExpr)
      ? ` data-dyn-quote-id="${escapeHtml(quoteIdExpr)}"`
      : ` onclick="this.dataset.dynQuoteId = (${escapeHtml(quoteIdExpr)}) ?? ''"`;
  }
  return `<button type="button" class="btn btn-secondary btn-sm" data-dyn-var-target="${escapeHtml(targetInputId)}"${quote} aria-haspopup="dialog" aria-controls="${dialogId}" aria-expanded="false">+ Variable</button>`;
}

export const VAR_PICKER_SCRIPT = `(function () {
  function init() {
    if (document.getElementById('${dialogId}')) return;
    const dialog = document.createElement('dialog');
    dialog.setAttribute('id', '${dialogId}');
    dialog.setAttribute('aria-label', 'Insert a variable');
    dialog.innerHTML = '<input class="form-input" type="search" aria-label="Search variables" placeholder="Search variables">' +
      '<p role="status"></p><div data-dyn-var-list></div><button class="btn btn-secondary btn-sm" type="button" data-dyn-var-close>Close</button>';
    document.body.appendChild(dialog);
    const search = dialog.querySelector('input');
    const status = dialog.querySelector('[role="status"]');
    const list = dialog.querySelector('[data-dyn-var-list]');
    const spanToken = ${SPAN_TOKEN_RE};
    const previews = new WeakMap();
    let active = null;

    function quoteIdFor(button) {
      const owner = button.closest('[data-quote-public-id], [data-quote-id]');
      return button.getAttribute('data-dyn-quote-id') || owner?.getAttribute('data-quote-public-id') ||
        owner?.getAttribute('data-quote-id') || document.querySelector('[data-frame-pick-quote]')?.value ||
        new URLSearchParams(location.search).get('quote_id');
    }

    function readSpans(field) {
      try {
        const spans = JSON.parse(field.getAttribute('data-dyn-spans') ?? '{}');
        return spans && typeof spans === 'object' && !Array.isArray(spans) ? spans : null;
      } catch { return null; }
    }

    function renderChips(field) {
      const preview = previews.get(field);
      if (!preview) return;
      const spans = readSpans(field);
      preview.row.textContent = '';
      for (const match of field.value.matchAll(spanToken)) {
        const label = preview.labels.get(spans?.[match[1]]?.var);
        if (label === undefined) continue;
        const chip = document.createElement('span');
        chip.className = 'badge';
        chip.textContent = label;
        preview.row.appendChild(chip);
      }
      preview.row.hidden = !preview.row.firstChild;
    }

    function updatePreview(field, groups) {
      let preview = previews.get(field);
      if (!preview) {
        const row = document.createElement('div');
        row.setAttribute('aria-label', 'Inserted variables');
        row.setAttribute('role', 'group');
        field.insertAdjacentElement('afterend', row);
        preview = { row, labels: new Map() };
        previews.set(field, preview);
        field.addEventListener('input', () => renderChips(field));
      }
      preview.labels.clear();
      for (const group of groups) {
        for (const item of group.items) preview.labels.set(item.id, item.label);
      }
      renderChips(field);
    }

    function closePicker() {
      if (!active) return;
      const button = active.button;
      button.setAttribute('aria-expanded', 'false');
      active = null;
      dialog.close();
      button.focus();
    }

    function insert(item) {
      const { field, start, end } = active;
      const spans = readSpans(field);
      if (!spans) {
        status.textContent = 'The saved variable references could not be read.';
        return;
      }
      const used = new Set(Object.keys(spans));
      for (const match of field.value.matchAll(spanToken)) used.add(match[1]);
      let n = 1;
      while (used.has('s' + n)) n++;
      const key = 's' + n;
      const token = '{{v:' + key + '}}';
      spans[key] = { var: item.id };
      if (start === null) field.value += token;
      else field.setRangeText(token, start, end, 'end');
      field.setAttribute('data-dyn-spans', JSON.stringify(spans));
      closePicker();
      field.focus();
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function renderList() {
      if (!active?.groups) return;
      const query = search.value.trim().toLowerCase();
      list.textContent = '';
      for (const group of active.groups) {
        const matches = group.items.filter(item =>
          item.label.toLowerCase().includes(query) || group.group.toLowerCase().includes(query));
        if (!matches.length) continue;
        const section = document.createElement('fieldset');
        const legend = document.createElement('legend');
        legend.textContent = group.group;
        section.appendChild(legend);
        for (const item of matches) {
          const option = document.createElement('button');
          option.type = 'button';
          option.className = 'btn btn-secondary btn-sm';
          option.textContent = item.example ? item.label + ' · ' + item.example : item.label;
          option.addEventListener('click', () => insert(item));
          section.appendChild(option);
        }
        list.appendChild(section);
      }
      status.textContent = list.firstChild ? '' : 'No matching variables.';
    }

    async function loadGroups(quoteId) {
      const response = await fetch('/api/admin/leadgen/dyn/variables?quote_id=' + encodeURIComponent(quoteId));
      if (!response.ok) throw new Error('Could not load variables.');
      return (await response.json()).groups;
    }

    // Restore chips for fields that already contain saved spans. Fields in
    // the same quote share this initial read. Opening the picker reads afresh.
    const initialLoads = new Map();
    for (const button of document.querySelectorAll('[data-dyn-var-target]')) {
      const field = document.getElementById(button.getAttribute('data-dyn-var-target'));
      if (!field?.hasAttribute('data-dyn-spans') || !field.value.match(spanToken)) continue;
      const quoteId = quoteIdFor(button);
      if (!quoteId) continue;
      if (!initialLoads.has(quoteId)) initialLoads.set(quoteId, loadGroups(quoteId));
      initialLoads.get(quoteId).then(groups => {
        if (!previews.has(field) && quoteIdFor(button) === quoteId) updatePreview(field, groups);
      }, () => {});
    }

    document.addEventListener('click', async event => {
      const button = event.target.closest?.('[data-dyn-var-target]');
      if (!button || active) return;
      const field = document.getElementById(button.getAttribute('data-dyn-var-target'));
      if (!field || (field.tagName !== 'INPUT' && field.tagName !== 'TEXTAREA') || field.disabled || field.readOnly) return;
      const quoteId = quoteIdFor(button);
      const state = { button, field, start: field.selectionStart, end: field.selectionEnd, groups: null };
      active = state;
      search.value = '';
      list.textContent = '';
      status.textContent = quoteId ? 'Loading variables…' : 'Select a quote to see its variables.';
      button.setAttribute('aria-expanded', 'true');
      dialog.showModal();
      search.focus();
      if (!quoteId) return;
      try {
        const groups = await loadGroups(quoteId);
        if (active !== state) return;
        state.groups = groups;
        updatePreview(field, groups);
        renderList();
      } catch {
        if (active === state) status.textContent = 'Could not load variables. Close and reopen to retry.';
      }
    });
    search.addEventListener('input', renderList);
    dialog.querySelector('[data-dyn-var-close]').addEventListener('click', closePicker);
    dialog.addEventListener('cancel', event => { event.preventDefault(); closePicker(); });
    dialog.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); closePicker(); return; }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const options = Array.from(list.querySelectorAll('button'));
      if (!options.length) return;
      const index = options.indexOf(event.target);
      if (index < 0 && event.target !== search) return;
      event.preventDefault();
      const next = event.key === 'ArrowDown' ? Math.min(index + 1, options.length - 1) : Math.max(0, index - 1);
      options[next].focus();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();`;
