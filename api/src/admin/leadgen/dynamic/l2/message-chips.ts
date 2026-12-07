import { SPAN_TOKEN_RE } from "../../../../public/leadgen/dynamic/shared/variables";

// The shared picker edits a textarea by selection offset. Keep that wire format
// and edit the literal text on either side of each picked variable separately.
export const MESSAGE_CHIPS_SCRIPT = `
  function mountMessageChips(field, parts, label, picker) {
    var active = null;
    var names = Object.create(null);
    function valueOf(part) { return part.getAttribute('data-l2-token') || part.value; }
    function offsetOf(part) {
      var offset = 0;
      for (var i = 0; i < parts.children.length && parts.children[i] !== part; i++) {
        offset += valueOf(parts.children[i]).length;
      }
      return offset;
    }
    function labelChips() {
      parts.querySelectorAll('[data-l2-ref]').forEach(function (chip) {
        var ref = chip.getAttribute('data-l2-ref');
        var name = names[ref] || 'Variable';
        chip.textContent = name;
        chip.setAttribute('aria-label', 'Remove ' + name);
        chip.title = 'Remove ' + name;
      });
    }
    parts.l2SetNames = function (labels) { names = labels; labelChips(); };
    function textPart(text) {
      var part = document.createElement('textarea');
      part.rows = 1;
      part.value = text;
      part.setAttribute('aria-labelledby', label.id);
      part.addEventListener('focus', function () { active = part; });
      part.addEventListener('input', function () {
        field.value = Array.prototype.map.call(parts.children, valueOf).join('');
      });
      parts.appendChild(part);
      return part;
    }
    function render(focus) {
      var caret = field.selectionEnd;
      var spans = JSON.parse(field.getAttribute('data-dyn-spans') || '{}');
      var text = field.value, last = 0, nextFocus, at = 0;
      var tokens = ${SPAN_TOKEN_RE};
      var match;
      parts.textContent = '';
      active = null;
      function literal(end) {
        var part = textPart(text.slice(last, end));
        if (caret >= last && caret <= end) { nextFocus = part; at = caret - last; }
      }
      while ((match = tokens.exec(text))) {
        var span = spans[match[1]];
        if (!span || !span.var) { continue; }
        literal(match.index);
        var chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'badge';
        chip.setAttribute('data-l2-token', match[0]);
        chip.setAttribute('data-l2-ref', span.var);
        parts.appendChild(chip);
        last = tokens.lastIndex;
      }
      parts.hidden = !last;
      field.hidden = !!last;
      label.setAttribute('for', field.id);
      if (!last) { if (focus) { field.focus(); } return; }
      literal(text.length);
      var first = parts.children[0];
      first.setAttribute('id', field.id + '-start');
      label.setAttribute('for', first.id);
      labelChips();
      active = nextFocus || parts.lastElementChild;
      if (focus) { active.focus(); active.setSelectionRange(at, at); }
    }
    parts.addEventListener('click', function (event) {
      var chip = event.target.closest('[data-l2-token]');
      if (!chip) { return; }
      var start = offsetOf(chip);
      field.value = field.value.slice(0, start) + field.value.slice(start + valueOf(chip).length);
      field.setSelectionRange(start, start);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    picker.addEventListener('click', function () {
      if (!active) { return; }
      var offset = offsetOf(active);
      field.setSelectionRange(offset + active.selectionStart, offset + active.selectionEnd);
    });
    field.addEventListener('input', function () {
      if (field.lgDynVarPreview && field.lgDynVarPreview.labels) { names = field.lgDynVarPreview.labels; }
      if (field.hidden || field.hasAttribute('data-dyn-spans')) { render(true); }
    });
    render(false);
  }

  function loadMessageNames(root, quote) {
    if (!root.querySelector('[data-l2-ref]')) { return; }
    var cached = root.l2MessageNames;
    if (!cached || cached.quote !== quote) {
      var url = '/api/admin/leadgen/dyn/variables' + (quote ? '?quote_id=' + encodeURIComponent(quote) : '');
      cached = root.l2MessageNames = { quote: quote, load: fetch(url).then(function (response) {
        if (!response.ok) { throw new Error('Could not load variable names.'); }
        return response.json();
      }).then(function (data) {
        var labels = Object.create(null);
        data.groups.forEach(function (group) {
          group.items.forEach(function (item) { labels[item.id] = item.label; });
        });
        return labels;
      }) };
    }
    cached.load.then(function (labels) {
      if (root.l2MessageNames !== cached) { return; }
      root.querySelectorAll('.l2-message-parts').forEach(function (parts) { parts.l2SetNames(labels); });
    }, function () {
      if (root.l2MessageNames === cached) { root.l2MessageNames = null; }
    });
  }`;
