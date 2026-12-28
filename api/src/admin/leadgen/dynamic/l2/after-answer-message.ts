import { ANSWER_LIST_NOTE } from "../answer-list-note";
import { FORMAT_DEFS } from "../../../../public/leadgen/dynamic/l1/formats";
import { MESSAGE_CHIPS_SCRIPT as inlineChipScript } from "./message-chips";

const formats = JSON.stringify(FORMAT_DEFS).replace(/[^\x00-\x7f]/g,
  ch => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));

export const messageChipsScript = (v2: boolean) => `
  var messageFormats = ${formats};
  var messageFormatLabels = Object.create(null);
  messageFormats.forEach(function (def) { messageFormatLabels[def.id] = def.label; });
  // Keep the existing caret, literal-text and chip-removal behavior.
  var mountInlineChips = (function () {
    ${inlineChipScript}
    return mountMessageChips;
  }());

  function mountMessageChips(field, parts, label, picker) {
    mountInlineChips(field, parts, label, picker);
    var row = picker.parentNode;
    var preview = row.appendChild(document.createElement('div'));
    preview.className = 'form-help';
    preview.setAttribute('data-l2-message-preview', '');
    preview.setAttribute('aria-live', 'polite');
    var controls = row.appendChild(document.createElement('div'));
    var items = Object.create(null);
${v2 ? `    var answersMissing = false;
` : ""}
    function render(buildControls) {
      if (buildControls) controls.textContent = '';
      preview.hidden = controls.hidden = parts.hidden;
      if (parts.hidden) return;
      preview.textContent = 'Shows as: ';
      var spans = JSON.parse(field.getAttribute('data-dyn-spans'));
      var used = Object.create(null);
      Array.prototype.forEach.call(parts.children, function (part) {
        var token = part.getAttribute('data-l2-token');
        if (!token) {
          preview.appendChild(document.createTextNode(part.value));
          return;
        }
        // The inline editor has already split this occurrence as {{v:<key>}}.
        var key = token.slice(4, -2);
        var span = spans[key];
        var item = items[span.var];
        var name = part.textContent;
        var formatLabel = messageFormatLabels[span.format];
        var chip = preview.appendChild(document.createElement('span'));
        chip.className = 'badge';
        chip.textContent = name + ' \\u00b7 ' + (formatLabel || (span.format ? 'Saved format' : 'Automatic'));
        if (buildControls && !used[key]) {
          var caption = controls.appendChild(document.createElement('label'));
          caption.className = 'form-label';
          caption.textContent = 'Format for ' + name;
          var select = caption.appendChild(document.createElement('select'));
          select.className = 'form-select';
          select.setAttribute('aria-label', caption.textContent);
          select.setAttribute('data-l2-message-format', key);
          addOption(select, '', 'Automatic');
          messageFormats.forEach(function (def) {
            // A multi-choice answer holds a list of picks, so the list formats apply to it.
            if (def.id === span.format || !item || !item.valueType || def.for.indexOf(item.valueType) !== -1 ||
              (item.multiChoice === true && def.for.indexOf('choice') !== -1)) {
              addOption(select, def.id, def.label);
            }
          });
          if (span.format && !formatLabel) addOption(select, span.format, 'Saved format').disabled = true;
          select.value = span.format || '';
          used[key] = true;
        }
      });
${v2 ? `      if (buildControls && answersMissing && Object.keys(used).some(function (key) { return spans[key].var.indexOf('answer:') === 0; })) {
        var note = controls.appendChild(document.createElement('p'));
        note.className = 'form-help';
        note.setAttribute('role', 'status');
        note.textContent = '${ANSWER_LIST_NOTE}';
      }
` : ""}    }

    function choose(event) {
      var key = event.target.getAttribute('data-l2-message-format');
      if (!key) return;
      var spans = JSON.parse(field.getAttribute('data-dyn-spans'));
      if (event.target.value) spans[key].format = event.target.value;
      else delete spans[key].format;
      field.setAttribute('data-dyn-spans', JSON.stringify(spans));
      render(false);
    }
    controls.addEventListener('input', choose);
    controls.addEventListener('change', choose);
    parts.addEventListener('input', function () { render(false); });
    parts.l2SetItems = function (catalogue) {
      if (items === catalogue.items) return;
      items = catalogue.items;
${v2 ? `      answersMissing = catalogue.answersMissing;
` : ""}      parts.l2SetNames(catalogue.labels);
      render(true);
    };
    field.addEventListener('input', function () {
      render(true);
      var messages = row.closest('[data-l2="after-messages"]');
      if (messages) loadMessageNames(messages.parentNode, quoteIdFor(messages.parentNode));
    });
    render(true);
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

  function loadMessageNames(root, quote) {
    if (!root.querySelector('[data-l2-ref]')) return;
    var cached = root.l2MessageNames;
    if (!cached || cached.quote !== quote) {
      var url = '/api/admin/leadgen/dyn/variables' + (quote ? '?quote_id=' + encodeURIComponent(quote) : '');
      cached = root.l2MessageNames = { quote: quote, load: fetch(url).then(function (response) {
        if (!response.ok) throw new Error('Could not load variable formats.');
        return response.json();
      }).then(function (data) {
        var labels = Object.create(null), items = Object.create(null);
        data.groups.forEach(function (group) {
          group.items.forEach(function (item) { labels[item.id] = item.label; items[item.id] = item; });
        });
        return markMultiChoice(quote, items).then(function (${v2 ? "missing" : ""}) { return { labels: labels, items: items${v2 ? ", answersMissing: missing" : ""} }; });
      }) };
    }
    cached.load.then(function (catalogue) {
      if (root.l2MessageNames !== cached) return;
      root.querySelectorAll('.l2-message-parts').forEach(function (parts) { parts.l2SetItems(catalogue); });
${v2 ? `      if (catalogue.answersMissing) root.l2MessageNames = null;
` : ""}    }, function () {
      if (root.l2MessageNames === cached) root.l2MessageNames = null;
    });
  }`;

export const MESSAGE_CHIPS_SCRIPT = messageChipsScript(true);
