import { ANSWER_LIST_NOTE } from "../answer-list-note";
import { FORMAT_DEFS } from "../../../../public/leadgen/dynamic/l1/formats";
import { SPAN_TOKEN_RE } from "../../../../public/leadgen/dynamic/shared/variables";
import { renderVarPickerButton } from "../var-picker";

export const cycleChoicesPath = "l6/condition-choices";

export function visualPicker(id: string): string {
  return renderVarPickerButton(id) + `<div id="${id}-formats"></div>`;
}

export function visualTextField(id: string, label: string, limit: number, automatic = false): string {
  return `<div class="form-group" data-l6-text-row><label class="form-label" for="${id}">${label}</label>
    <input type="text" class="form-input" id="${id}" data-l6-span-text maxlength="${limit}"${automatic ? ' placeholder="Automatic"' : ""}>
    ${visualPicker(id)}<span class="form-help" role="status" data-l6-text-status></span></div>`;
}

const definitions = JSON.stringify(FORMAT_DEFS).replace(/[^\x00-\x7f]/g, ch => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));

// The picker reads the nearest data-lg-quote-id. Keep it in sync for both
// the common Visual fields and the fields specific to each kind.
export const visualQuoteContextScript = `
  var openingQuote = window.location && new URLSearchParams(window.location.search).get('quote_id');
  function quoteContext(root) {
    var select = document.querySelector('[data-frame-pick-quote]');
    root.removeAttribute('data-lg-quote-id');
    var owner = root.closest('[data-lg-quote-id]');
    var quote = (select && select.value) || (owner && owner.getAttribute('data-lg-quote-id')) || openingQuote || '';
    if (quote) root.setAttribute('data-lg-quote-id', quote);
    return quote;
  }`;

// Both Visual inspector groups and the quote's frame editor author the same
// span shape as the shared picker. Each input keeps its own list of occurrences.
export const visualFormatScriptFor = (v2: boolean) => `
var l6Formats = (function () {
  var formats = ${definitions};
  var tokens = ${SPAN_TOKEN_RE};
  var catalogues = document.l6FormatCatalogues || (document.l6FormatCatalogues = Object.create(null));
  var edits = document.l6EditedFormats || (document.l6EditedFormats = new WeakMap());
  function remember(input, state, key, span, previous) {
    if (!state.owner || input.hasAttribute('data-dyn-pick-only')) return;
    var byKey = edits.get(state.owner) || Object.create(null);
    var current = byKey[key];
    if (!current || current.ref !== span.var) current = { ref: span.var, previous: [] };
    if (current.previous.indexOf(previous) === -1) current.previous.push(previous);
    current.format = span.format;
    byKey[key] = current;
    edits.set(state.owner, byKey);
  }
  // L1 also collects the node on tab changes and Save. Its other inputs may
  // still hold an earlier format. Restore only a choice the operator replaced.
  function restore(owner, key, picked, stored) {
    var byKey = edits.get(owner);
    var edit = byKey && byKey[key];
    return edit && edit.ref === picked.var && edit.format === picked.format &&
      stored && stored.var === edit.ref && stored.format !== edit.format && edit.previous.indexOf(stored.format) !== -1;
  }
  function catalogue(quote) {
    if (!catalogues[quote]) {
      var entry = catalogues[quote] = {};
      entry.ready = fetch('/api/admin/leadgen/dyn/variables' + (quote ? '?quote_id=' + encodeURIComponent(quote) : ''))
        .then(function (response) {
          if (!response.ok) throw new Error('Could not load variable formats.');
          return response.json();
        }).then(function (data) {
          var labels = Object.create(null);
          var items = Object.create(null);
          data.groups.forEach(function (group) {
            group.items.forEach(function (item) { items[item.id] = item; labels[item.id] = item.label; });
          });
${v2 ? `          return markMultiChoice(quote, items).then(function (missing) {
            entry.answersMissing = missing;` : `          return markMultiChoice(quote, items).then(function () {`}
            entry.labels = labels;
            entry.items = items;
            return entry;
          });
        }).catch(function () { delete catalogues[quote]; });
    }
    return catalogues[quote];
  }
  // The quote's answer list marks a multi-choice answer; the shared list does not.
  // When it cannot load, the formats follow the shared value type alone${v2 ? ` and a note says so` : ""}.
  function markMultiChoice(quote, items) {
    var answers = quote && Object.keys(items).some(function (id) { return id.indexOf('answer:') === 0; });
    if (!answers) return Promise.resolve(${v2 ? `false` : ""});
    return fetch('/api/admin/leadgen/dyn/l1/variables?answer_refs=1&quote_id=' + encodeURIComponent(quote))
      .then(function (response) {
        if (!response.ok) throw new Error('Could not load the answer list.');
        return response.json();
      }).then(function (data) {
        data.groups.forEach(function (group) {
          group.items.forEach(function (answer) {
            var item = items[answer.id];
            if (item && answer.multiChoice === true) items[answer.id] = Object.assign({}, item, { multiChoice: true });
          });
        });
${v2 ? `        return false;
      }).catch(function () { return true; });` : `      }).catch(function () {});`}
  }
  function spansOf(input) {
    try { return JSON.parse(input.getAttribute('data-dyn-spans') || '{}') || {}; }
    catch (error) { return {}; }
  }
  function numericChoices(entry, quote) {
    if (!entry.choiceRequest) {
      entry.choiceRequest = fetch('/api/admin/leadgen/dyn/${cycleChoicesPath}?quote_id=' + encodeURIComponent(quote))
        .then(function (response) { if (response.ok) return response.json(); })
        .then(function (data) { if (data) entry.choices = data.choices || {}; })
        .catch(function () {});
    }
    return entry.choiceRequest;
  }
  function defaultTextFormat(ref, type, choices) {
    if (ref.indexOf('timer:') === 0) return 'mmss';
    if (type === 'date') return 'date_md_short';
    if (type === 'choice' || (ref.indexOf('answer:') === 0 && ['text', 'bool'].indexOf(type) !== -1)) return 'words';
    if (type === 'number' && ref.indexOf('answer:') === 0 && choices) {
      return choices[ref] && choices[ref].length ? 'words' : 'unit_visitor';
    }
    return '';
  }
  function appendOption(select, id, label) {
    var option = document.createElement('option');
    option.value = id;
    option.textContent = label;
    return select.appendChild(option);
  }
${v2 ? `  function showNote(state, text) {
    if (!state.note) {
      state.note = document.createElement('p');
      state.note.className = 'form-help';
    }
    state.note.textContent = text;
    state.note.hidden = !text;
    state.list.appendChild(state.note); // after the rows
  }
` : ""}  function render(input, state, notify) {
    var spans = spansOf(input);
    var keys = [];
    input.value.replace(tokens, function (token, key) {
      var span = Object.prototype.hasOwnProperty.call(spans, key) && spans[key];
      if (span && typeof span.var === 'string' && keys.indexOf(key) === -1) keys.push(key);
      return token;
    });
    var entry = keys.length && catalogue(state.quote);
    if (entry && !entry.items && state.waiting !== entry) {
      state.waiting = entry;
      entry.ready.then(function (loaded) {
        var group = input.closest('[data-dyn-group]');
${v2 ? `        if (state.waiting !== entry || group && group.l6Owner !== state.owner) return;
        if (loaded) render(input, state, true);
        else showNote(state, 'Could not load the format choices. Open this part again to retry.');` : `        if (loaded && state.waiting === loaded && (!group || group.l6Owner === state.owner)) render(input, state, true);`}
      });
    }
    var picked = input.hasAttribute('data-dyn-pick-only');
    var changed = false;
    function stillSelected() {
      var group = input.closest('[data-dyn-group]');
      return state.quote === quote && (!group || group.l6Owner === state.owner);
    }
    var quote = state.quote;
    var rows = keys.map(function (key) {
      var span = spans[key];
      var item = entry.items && entry.items[span.var];
      var type = item && item.valueType;
      var numericAnswer = !picked && type === 'number' && span.var.indexOf('answer:') === 0;
      if (numericAnswer && !span.format && quote && !entry.choices && state.choiceWait !== entry) {
        state.choiceWait = entry;
        numericChoices(entry, quote).then(function () {
          if (entry.choices && state.choiceWait === entry && stillSelected()) render(input, state, true);
        });
      }
      var automatic = picked ? '' : defaultTextFormat(span.var, type, entry.choices);
      if (state.fresh[key] === span.var && (automatic || item && !numericAnswer)) {
        // Numeric quantities already use the visitor's unit automatically.
        if (automatic && automatic !== 'unit_visitor' && !span.format) {
          span.format = automatic;
          remember(input, state, key, span, undefined);
          changed = true;
        }
        delete state.fresh[key];
      }
      // The axis formatter receives ISO days even when its source is an epoch.
      var formatType = input.getAttribute('data-l6-format-type') === 'date' ? 'date'
        : type || (span.var.indexOf('timer:') === 0 ? 'timer' : '');
      // A multi-choice answer holds a list of picks, so the list formats apply to it.
      var list = formatType !== 'date' && !!item && item.multiChoice === true;
      return { key: key, span: span, label: item ? item.label : 'Variable', type: formatType, list: list,
        value: span.format || automatic || (picked || !formatType ? '' : 'as_is') };
    });
    if (changed) input.setAttribute('data-dyn-spans', JSON.stringify(spans));
    Object.keys(state.rows).forEach(function (key) {
      if (keys.indexOf(key) !== -1) return;
      state.list.removeChild(state.rows[key].label);
      delete state.rows[key];
    });
    var reorder = keys.some(function (key, index) {
      return !state.rows[key] || state.list.children[index] !== state.rows[key].label;
    });
    rows.forEach(function (row) {
      var view = state.rows[row.key];
      if (!view) {
        var label = document.createElement('label');
        label.className = 'form-label';
        var caption = label.appendChild(document.createElement('span'));
        var select = label.appendChild(document.createElement('select'));
        select.className = 'form-input';
        select.setAttribute('id', input.id + '-format-' + row.key);
        select.setAttribute('data-l6-format', row.key);
        view = state.rows[row.key] = { label: label, caption: caption, select: select };
        var choose = function () {
          var current = spansOf(input);
          var span = current[row.key];
          if (!span || span.var !== view.ref || (span.format || '') === select.value) return;
          var previous = span.format;
          if (select.value) span.format = select.value;
          else delete span.format;
          remember(input, state, row.key, span, previous);
          input.setAttribute('data-dyn-spans', JSON.stringify(current));
          delete state.fresh[row.key];
          input.dispatchEvent(new Event('input', { bubbles: true }));
        };
        select.addEventListener('input', choose);
        select.addEventListener('change', choose);
      }
      if (reorder) state.list.appendChild(view.label);
      view.ref = row.span.var;
      var name = 'Format for ' + row.label;
      if (view.caption.textContent !== name) {
        view.caption.textContent = name;
        view.select.setAttribute('aria-label', name);
      }
      function allowed(def) {
        return def.id === 'as_is' || def.for.indexOf(row.type) !== -1 || (row.list && def.for.indexOf('choice') !== -1);
      }
      var savedOnly = row.span.format && !formats.some(function (def) { return def.id === row.span.format && allowed(def); })
        ? row.span.format : '';
      var signature = JSON.stringify([row.type, row.list, savedOnly]);
      if (view.signature !== signature) {
        view.signature = signature;
        view.select.textContent = '';
        if (picked || !row.type) appendOption(view.select, '', 'Automatic');
        formats.forEach(function (def) { if (allowed(def)) appendOption(view.select, def.id, def.label); });
        if (savedOnly) {
          var def = formats.filter(function (candidate) { return candidate.id === savedOnly; })[0];
          var saved = appendOption(view.select, savedOnly, def ? def.label : 'Saved format');
          saved.disabled = true;
        }
      }
      if (view.select.value !== row.value) view.select.value = row.value;
    });
${v2 ? `    showNote(state, entry && entry.answersMissing && rows.some(function (row) {
      return row.span.var.indexOf('answer:') === 0 && !row.list;
    }) ? '${ANSWER_LIST_NOTE}' : '');
` : ""}    if (changed && notify) input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function bind(input, quote) {
    var state = input.l6Formats;
    var list = state ? state.list : document.getElementById(input.id + '-formats');
    if (!list) return;
    var group = input.closest('[data-dyn-group]');
    var owner = group && group.l6Owner;
    if (!state) {
      state = input.l6Formats = { list: list, fresh: Object.create(null), rows: Object.create(null) };
      var button = document.querySelector('[data-dyn-var-target="' + input.id + '"]');
      button.addEventListener('click', function () {
        catalogue(state.quote);
        state.before = spansOf(input);
      });
      input.addEventListener('input', function (event) {
        if (state.before && event.bubbles !== false) {
          var spans = spansOf(input);
          Object.keys(spans).forEach(function (key) {
            if (!Object.prototype.hasOwnProperty.call(state.before, key)) state.fresh[key] = spans[key].var;
          });
          state.before = null;
        }
        render(input, state, false);
      });
    }
${v2 ? `    // A list that did not load is asked for again when the part opens.
    if (catalogues[quote] && catalogues[quote].answersMissing) delete catalogues[quote];
` : ""}    if (state.quote !== quote || state.owner !== owner) {
      state.quote = quote;
      state.owner = owner;
      state.before = null;
      state.fresh = Object.create(null);
      state.waiting = null;
      state.choiceWait = null;
    }
    render(input, state, false);
  }
  return { bind: bind, catalogue: catalogue, restore: restore };
}());`;

export const visualFormatScript = visualFormatScriptFor(true);
