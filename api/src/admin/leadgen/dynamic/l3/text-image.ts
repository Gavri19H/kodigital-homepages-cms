import { FUNNEL_TOKEN_ROLES, funnelTokenRoleLabel } from "../../../../public/leadgen/designs/theme";
import { COMPARE_CHIPS, L3_IMAGE_TYPES, L3_TEXT_TYPES } from "../../../../public/leadgen/dynamic/l3/options";
import { SPAN_TOKEN_RE } from "../../../../public/leadgen/dynamic/shared/variables";
import type { DynInspectorGroup } from "../slots";
import { renderVarPickerButton, VAR_PICKER_SCRIPT } from "../var-picker";

// A dyn-group owns the compound setting. In V2 its detail inputs are the catalogue rows
// beside the widget slot. The classic group uses the controls in its own root.
const catalogueDetails = `
    function syncDetails(root, fields, enabled, populate) {
      if (!root.hasAttribute('data-insp-widget-slot')) { return; }
      var panel = root.closest('[data-insp-entry]');
      var entry = panel.getAttribute('data-insp-entry');
      var caption = root.parentNode.querySelector('.form-label');
      var toggle = root.querySelector('label.lg-check');
      if (populate && caption && toggle && caption.parentNode !== toggle) {
        var checkbox = toggle.querySelector('input');
        toggle.textContent = '';
        toggle.appendChild(checkbox);
        toggle.appendChild(caption);
      }
      fields.forEach(function (field) {
        var row = panel.querySelector('[data-insp-control="' + entry + '/' + field.path + '"]');
        if (!row || !row.hasAttribute('data-insp-covered-by')) { return; }
        var source = root.querySelector(field.selector);
        source.closest('.form-group').hidden = true;
        if (field.choices) {
          var prop = source.getAttribute('type') === 'checkbox' ? 'checked' : 'value';
          row.querySelectorAll('[data-insp-option]').forEach(function (button) {
            var value = field.choices[button.getAttribute('data-insp-option')];
            button.disabled = !enabled;
            if (populate) { button.setAttribute('aria-pressed', String(source[prop] === value)); }
            else if (button.getAttribute('aria-pressed') === 'true') { source[prop] = value; }
          });
        } else {
          var input = row.querySelector('[data-insp-input]');
          input.disabled = !enabled;
          if (populate) {
            ['min', 'max', 'step', 'maxlength', 'placeholder'].forEach(function (attr) {
              if (source.hasAttribute(attr)) { input.setAttribute(attr, source.getAttribute(attr)); }
            });
            input.value = source.value;
          } else { source.value = input.value; }
        }
      });
    }`;

const countUp: DynInspectorGroup = {
  lane: "l3", key: "count_up", target: { kind: "component", forTypes: L3_TEXT_TYPES },
  tab: "motion", title: "Count up",
  html: () => `
    <div class="form-group lg-inspector-field">
      <label class="lg-check"><input type="checkbox" /> Count up when shown</label>
    </div>
    <div class="form-group lg-inspector-field">
      <label class="form-label" for="lg-count-up-from">Count up from</label>
      <input class="form-input" id="lg-count-up-from" type="number" step="any" value="0" disabled />
    </div>
    <div class="form-group lg-inspector-field">
      <label class="form-label" for="lg-count-up-seconds">Count up time (seconds)</label>
      <input class="form-input" id="lg-count-up-seconds" type="number" min="0.3" max="10" step="any" value="1.5" disabled />
    </div>
    <div class="form-group lg-inspector-field">
      <label class="lg-check"><input type="checkbox" data-count-up-in-turn disabled /> Numbers count one after another</label>
      <p class="form-hint">Each number starts from the one before. Text after a number shows when the next number starts.</p>
    </div>`,
  script: `${catalogueDetails}
    var countUpDetails = [
      { path: 'animation/count-up-from', selector: '#lg-count-up-from' },
      { path: 'animation/count-up-time', selector: '#lg-count-up-seconds' },
      { path: 'animation/several-numbers', selector: '[data-count-up-in-turn]',
        choices: { 'Count together': false, 'Count one after another': true } }
    ];
    function countUpNumbers(root, enabled, visit) {
      ['from', 'seconds'].forEach(function (key) {
        var input = root.querySelector('#lg-count-up-' + key);
        input.disabled = !enabled;
        visit(key, input, Number(input.getAttribute('value')));
      });
    }
    window.__LG_STUDIO_DYN__.group('count_up', {
      populate: function (node, root) {
        var saved = node.props && node.props.dyn && node.props.dyn.count_up;
        var shown = root.countUpShown = { on: !!saved, in_turn: !!(saved && saved.in_turn === true) };
        root.querySelector('[type="checkbox"]').checked = !!saved;
        countUpNumbers(root, !!saved, function (key, input, fallback) {
          input.value = saved && saved[key] != null ? saved[key] : fallback;
          shown[key] = input.value;
        });
        var inTurn = root.querySelector('[data-count-up-in-turn]');
        inTurn.checked = shown.in_turn;
        inTurn.disabled = !saved;
        syncDetails(root, countUpDetails, !!saved, true);
      },
      collect: function (node, root) {
        var enabled = root.querySelector('[type="checkbox"]').checked;
        var dyn = node.props && node.props.dyn;
        var saved = dyn && dyn.count_up;
        var shown = root.countUpShown;
        var changed = enabled !== shown.on;
        var starting = changed && enabled && !saved;
        var next = Object.assign({}, saved);
        syncDetails(root, countUpDetails, enabled, false);
        countUpNumbers(root, enabled, function (key, input, fallback) {
          if (!starting && input.value === shown[key]) { return; }
          changed = true;
          shown[key] = input.value;
          var value = Number(input.value);
          if (input.value !== '' && (value !== fallback || (saved && key in saved))) {
            next[key] = value;
          } else { delete next[key]; }
        });
        var inTurn = root.querySelector('[data-count-up-in-turn]');
        inTurn.disabled = !enabled;
        if (inTurn.checked !== shown.in_turn || starting) {
          if (inTurn.checked) { next.in_turn = true; }
          else { delete next.in_turn; }
          changed = true;
        }
        if (!changed) { return; }
        shown.on = enabled;
        shown.in_turn = inTurn.checked;
        if (enabled) {
          node.props = node.props || {};
          node.props.dyn = dyn || {};
          node.props.dyn.count_up = next;
        } else if (dyn) {
          delete dyn.count_up;
          if (!Object.keys(dyn).length) { delete node.props.dyn; }
        }
      }
    });`,
};

// X5: v2 = the full editor, whose library window shows videos only; the classic Studio keeps its bytes (slots.ts v2Script).
const mediaScript = (v2: boolean) => `
    function bindMediaRows(root) {
      var covered = root.mediaCovered;
      if (!covered || root.mediaRows) { return; }
      var prefix = 'part-picture/content/';
      var file = covered[prefix + 'video-and-moving-picture/video-file'];
      var loop = covered[prefix + 'video-and-moving-picture/play-in-a-loop'];
      if (!file || !loop) { return; }
      var settings = root.querySelector('[data-video-settings]');
      var checkbox = settings.querySelector('[type="checkbox"]');
      var loopInput = loop.querySelector('[data-insp-input]');
      root.mediaRows = { file: file, loop: loop, loopInput: loopInput };
      file.querySelector('button').addEventListener('click', function () { settings.querySelector('button').onclick(); });
      loopInput.addEventListener('change', function () {
        checkbox.checked = loopInput.checked;
        checkbox.dispatchEvent(new Event('change', { bubbles: true }));
      });
      var slot = root.closest('[data-insp-widget-slot="media"]');
      var address = covered[prefix + 'or-a-web-address'];
      if (address) {
        address.removeChild(address.querySelector('[data-insp-input]'));
        slot.mediaKey.setAttribute('aria-label', address.querySelector('.form-label').textContent);
        address.appendChild(slot.mediaKey);
      }
      // Description and style use the existing picker session and its picture target.
      ['describe-the-picture', 'ai-style'].forEach(function (name) {
        var row = covered[prefix + 'create-with-ai/' + name];
        if (!row) { return; }
        var control = row.querySelector('[data-insp-input]');
        var button = document.createElement('button');
        button.setAttribute('type', 'button');
        button.className = 'btn btn-sm btn-outline';
        button.textContent = name === 'ai-style' ? 'Choose AI style' : 'Describe the picture';
        row.removeChild(control);
        row.appendChild(button);
        button.addEventListener('click', function () {
          var choose = slot.querySelector('[data-insp-media-choose]');
          var dialog = document.getElementById('lg-media-picker');
          if (choose.disabled || !dialog) { return; }
          choose.click();
          var preset = name === 'ai-style' && dialog.querySelector('[data-ai-presets] button');
          (preset || dialog.querySelector('#lg-media-ai-prompt')).focus();
        });
      });
    }
    function mediaKind(root, selected) {
      var radios = root.querySelectorAll('[type="radio"]');
      var kind = '';
      for (var i = 0; i < radios.length; i++) {
        var radio = radios[i];
        if (selected) { radio.checked = radio.value === selected; }
        if (radio.checked) { kind = radio.value; }
      }
      root.querySelector('[data-video-settings]').hidden = kind !== 'video' || !!root.mediaRows;
      if (root.mediaRows) {${v2 ? `
        if (kind === 'video' && !root.hidden) {
          var fold = root.mediaRows.file.closest('details');
          if (fold) fold.open = true;
        }` : ""}
        root.mediaRows.file.hidden = root.mediaRows.loop.hidden = root.hidden || kind !== 'video';
      }
      return kind;
    }
    function populateVideoFields(root, saved) {
      var file = root.querySelector('#lg-l3-video-file');
      file.value = saved.video || '';
      root.querySelector('[type="checkbox"]').checked = saved.loop !== false;
      if (root.mediaRows) { root.mediaRows.loopInput.checked = saved.loop !== false; }
      return file;
    }
    window.__LG_STUDIO_DYN__.group('media', {
      populate: function (node, root) {
        var saved = (node.props && node.props.dyn && node.props.dyn.media) || {};
        bindMediaRows(root);
        mediaKind(root, saved.kind || 'picture');
        var file = populateVideoFields(root, saved);
        root.querySelector('button').onclick = function () {
          openMediaPicker({
            input: file,${v2 ? `
            kind: 'video',` : ""}
            onpick: function () { file.dispatchEvent(new Event('change', { bubbles: true })); }
          });
        };
      },
      collect: function (node, root) {
        var kind = mediaKind(root);
        if (!kind) { return; } // An unrecognised saved kind has no checked radio.
        var dyn = node.props && node.props.dyn;
        var saved = dyn && dyn.media;
        var next = saved && saved.kind === kind ? saved : { kind: kind };
        if (kind === 'video') {
          var file = root.querySelector('#lg-l3-video-file').value;
          if (next !== saved || file !== (saved.video || '')) { next.video = file; }
          var loop = root.querySelector('[type="checkbox"]').checked;
          if (root.mediaRows) { root.mediaRows.loopInput.checked = loop; }
          if (loop !== (next.loop !== false)) { next.loop = loop; }
        } else {
          populateVideoFields(root, next);
        }
        if (kind === 'picture') {
          if (saved && saved.kind !== 'picture') {
            delete dyn.media;
            if (!Object.keys(dyn).length) { delete node.props.dyn; }
          }
          return;
        }
        node.props = node.props || {};
        node.props.dyn = dyn || {};
        node.props.dyn.media = next;
      }
    });`;

const media: DynInspectorGroup = {
  lane: "l3", key: "media", target: { kind: "component", forTypes: L3_IMAGE_TYPES },
  tab: "content", title: "Media",
  html: () => `
    <div role="radiogroup" aria-label="Media" class="studio-toolbar">
      <label class="lg-check"><input type="radio" name="lg-l3-media" value="picture" checked> Picture</label>
      <label class="lg-check"><input type="radio" name="lg-l3-media" value="video"> Video</label>
      <label class="lg-check"><input type="radio" name="lg-l3-media" value="moving"> Moving picture</label>
    </div>
    <div data-video-settings hidden>
      <div class="form-group lg-inspector-field">
        <label class="form-label" for="lg-l3-video-file">Video file</label>
        <div class="lg-choice-image-row">
          <input class="form-input" id="lg-l3-video-file" type="text" readonly>
          <button class="btn btn-sm btn-outline" type="button">Choose video</button>
        </div>
      </div>
      <label class="lg-check lg-inspector-field"><input type="checkbox" checked> Play in a loop</label>
    </div>`,
  script: mediaScript(false),
  v2Script: mediaScript(true),
};

const compareLabels = {
  left_caption: "Left caption", left_label: "Left label",
  right_caption: "Right caption", right_label: "Right label",
};

// R5 N-12: up to three chips per side ("left_chips.0" = the first left chip).
const compareChipFields = (["left", "right"] as const).flatMap(side => Array.from({ length: COMPARE_CHIPS }, (_, i) => ({
  key: `${side}_chips.${i}`, id: `lg-l3-compare-${side}-chip-${i + 1}`, label: `${side === "left" ? "Left" : "Right"} chip ${i + 1}`,
})));

const compare: DynInspectorGroup = {
  lane: "l3", key: "compare", target: { kind: "component", forTypes: L3_IMAGE_TYPES },
  tab: "content", title: "Compare",
  html: () => `
    <div role="radiogroup" aria-label="Mode" class="studio-toolbar">
      <label class="lg-check"><input type="radio" name="lg-l3-compare" value="single" checked> Single</label>
      <label class="lg-check"><input type="radio" name="lg-l3-compare" value="compare"> Compare (drag)</label>
    </div>
    <div data-compare-settings hidden>
      <div class="form-group lg-inspector-field">
        <label class="form-label" for="lg-l3-compare-right">Right picture</label>
        <div class="lg-choice-image-row">
          <input class="form-input" id="lg-l3-compare-right" type="text" readonly>
          <button class="btn btn-sm btn-outline" type="button">Choose right picture</button>
        </div>
      </div>
      ${Object.entries(compareLabels).map(([key, label]) => {
        const id = "lg-l3-compare-" + key.replace("_", "-");
        return `<div class="form-group lg-inspector-field">
          <label class="form-label" for="${id}">${label}</label>
          <input class="form-input" id="${id}" type="text" maxlength="120" data-compare-text="${key}">
          ${renderVarPickerButton(id)}
        </div>`;
      }).join("")}
      ${compareChipFields.map(({ key, id, label }) => `<div class="form-group lg-inspector-field">
          <label class="form-label" for="${id}">${label}</label>
          <input class="form-input" id="${id}" type="text" maxlength="40" data-compare-text="${key}">
          ${renderVarPickerButton(id)}
        </div>`).join("")}
      <label class="lg-check lg-inspector-field"><input type="checkbox" id="lg-l3-compare-gradient"> Dark gradient behind the text</label>
      <div class="form-group lg-inspector-field">
        <label class="form-label" for="lg-l3-compare-start">Handle starts at (%)</label>
        <input class="form-input" id="lg-l3-compare-start" type="number" min="5" max="95" step="1" value="50">
      </div>
    </div>`,
  script: VAR_PICKER_SCRIPT + `
    function fieldSpans(text, spans) {
      var used = Object.create(null);
      var token = ${SPAN_TOKEN_RE};
      var match;
      while (spans && (match = token.exec(text))) {
        if (Object.prototype.hasOwnProperty.call(spans, match[1])) { used[match[1]] = spans[match[1]]; }
      }
      return used;
    }
    function setFieldSpans(input, spans) {
      if (Object.keys(spans).length) { input.setAttribute('data-dyn-spans', JSON.stringify(spans)); }
      else { input.removeAttribute('data-dyn-spans'); }
    }
    function singleLine(text) {
      return text.replace(/\\r\\n?|\\n/g, ' ');
    }
    // R5 N-12: a chip field is named "<side>_chips.<n>"; the saved chips are a list.
    function savedText(saved, key) {
      var dot = key.indexOf('.');
      if (!saved) { return undefined; }
      if (dot < 0) { return saved[key]; }
      var list = saved[key.slice(0, dot)];
      return Array.isArray(list) ? list[Number(key.slice(dot + 1))] : undefined;
    }
    function compareInputs(root) {
      return root.compareTextInputs || root.querySelectorAll('[data-compare-text]');
    }
    function placeCompareText(root) {
      if (root.compareTextInputs || root.getAttribute('data-insp-covers') !== 'part-beforeafter/content/left-label') { return; }
      var panel = root.closest('[data-insp-entry]');
      root.compareTextInputs = [];
      root.querySelector('[role="radiogroup"]').hidden = true;
      Array.prototype.forEach.call(root.querySelectorAll('[data-compare-text]'), function (input) {
        var key = input.getAttribute('data-compare-text');
        if (key.indexOf('.') !== -1) { return; } // The two chip lists have their own catalogue rows.
        var row = panel.querySelector('[data-insp-control="part-beforeafter/content/' + key.replace('_', '-') + '"]');
        var host = row.querySelector('[data-insp-widget-slot]') || row;
        var drawn = row.querySelector('[data-insp-input]');
        if (drawn) { drawn.parentNode.removeChild(drawn); }
        var picker = input.parentNode.querySelector('[data-dyn-var-target]');
        var id = 'lg-insp-compare-' + key;
        input.setAttribute('id', id);
        input.setAttribute('aria-label', row.querySelector('.form-label').textContent);
        if (key === 'left_label' || key === 'right_label') { input.setAttribute('maxlength', '40'); }
        picker.setAttribute('data-dyn-var-target', id);
        host.appendChild(input);
        host.appendChild(picker);
        root.compareTextInputs.push(input);
      });
    }
    function populateCompare(root, saved) {
      placeCompareText(root);
      root.querySelector('[value="single"]').checked = !saved;
      root.querySelector('[value="compare"]').checked = !!saved;
      root.querySelector('[data-compare-settings]').hidden = !saved || !!root.compareTextInputs;
      var file = root.querySelector('#lg-l3-compare-right');
      file.value = saved ? saved.right : '';
      root.querySelector('#lg-l3-compare-start').value = saved && saved.start != null ? saved.start : 50;
      root.querySelector('#lg-l3-compare-gradient').checked = !!(saved && saved.gradient);
      Array.prototype.forEach.call(compareInputs(root), function (input) {
        var key = input.getAttribute('data-compare-text');
        var text = savedText(saved, key) || '';
        input.value = singleLine(text);
        setFieldSpans(input, fieldSpans(text, saved && saved.spans));
      });
      root.compareShown = saved ? compareFields(root, saved) : null;
      return file;
    }
    function sameSpan(first, second) {
      return first && second && first.var === second.var && first.format === second.format;
    }
    function collectCompareText(root, saved, next) {
      var known = Object.create(null);
      var stored = (saved && saved.spans) || {};
      Object.keys(stored).forEach(function (key) { known[key] = stored[key]; });
      // Row values share the caption span map. Reserve their tokens when a
      // different field picks a new variable with the same local token name.
      var rows = saved && saved.rows_under_pictures;
      var allText = Array.isArray(rows) ? rows.map(function (row) {
        return row && [row.left, row.right].join(' ');
      }).join(' ') : '';
      if (root.compareTextInputs && saved) {
        allText += ' ' + (saved.left_chips || []).concat(saved.right_chips || []).join(' ');
      }
      var spans = fieldSpans(allText, stored);
      var fields = Array.prototype.map.call(compareInputs(root), function (input) {
        var name = input.getAttribute('data-compare-text');
        var original = savedText(saved, name);
        var text = typeof original === 'string' && input.value === singleLine(original) ? original : input.value;
        var picked = JSON.parse(input.getAttribute('data-dyn-spans') || '{}');
        Object.keys(picked).forEach(function (key) { if (!known[key]) { known[key] = picked[key]; } });
        var refs = fieldSpans(text, picked);
        allText += ' ' + text;
        Object.keys(refs).forEach(function (key) {
          if (!spans[key] || sameSpan(stored[key], refs[key])) {
            spans[key] = refs[key];
          }
        });
        return { input: input, name: name, text: text, refs: refs };
      });
      // A token copied to another field can still use its original binding.
      var shared = fieldSpans(allText, known);
      Object.keys(shared).forEach(function (key) { if (!spans[key]) { spans[key] = shared[key]; } });
      // The picker numbers tokens per field. Two fields can pick different
      // variables under the same key, but the saved comparison shares one map.
      var serial = 0;
      fields.forEach(function (field) {
        var text = field.text;
        Object.keys(field.refs).forEach(function (key) {
          if (sameSpan(spans[key], field.refs[key])) { return; }
          var fresh;
          do { fresh = (++serial).toString(36); } while (allText.indexOf('{{v:' + fresh + '}}') !== -1);
          spans[fresh] = field.refs[key];
          text = text.split('{{v:' + key + '}}').join('{{v:' + fresh + '}}');
        });
        if (text !== field.text) { field.input.value = singleLine(text); }
        setFieldSpans(field.input, fieldSpans(text, spans));
        var dot = field.name.indexOf('.');
        if (dot >= 0) {
          var listKey = field.name.slice(0, dot);
          if (text.trim()) { (next[listKey] = next[listKey] || []).push(text); }
        } else if (text || (saved && saved[field.name] === '')) { next[field.name] = text; }
      });
      return spans;
    }
    function compareFields(root, saved) {
      var fields = { right: root.querySelector('#lg-l3-compare-right').value };
      var start = root.querySelector('#lg-l3-compare-start').value;
      if (start !== '' && (Number(start) !== 50 || (saved && saved.start !== undefined))) {
        fields.start = Number(start);
      }
      if (root.querySelector('#lg-l3-compare-gradient').checked) { fields.gradient = true; }
      return { fields: fields, spans: collectCompareText(root, saved, fields) };
    }
    function applyCompareEdits(target, shown, current) {
      var changed = false;
      Object.keys(Object.assign(Object.create(null), shown, current)).forEach(function (key) {
        if (JSON.stringify(shown[key]) === JSON.stringify(current[key])) { return; }
        if (Object.prototype.hasOwnProperty.call(current, key)) { target[key] = current[key]; }
        else { delete target[key]; }
        changed = true;
      });
      return changed;
    }
    window.__LG_STUDIO_DYN__.group('compare', {
      populate: function (node, root) {
        var saved = node.props && node.props.dyn && node.props.dyn.compare;
        var file = populateCompare(root, saved);
        root.querySelector('button').onclick = function () {
          openMediaPicker({
            input: file,
            onpick: function () { file.dispatchEvent(new Event('change', { bubbles: true })); }
          });
        };
      },
      collect: function (node, root) {
        var dyn = node.props && node.props.dyn;
        if (!root.querySelector('[value="compare"]').checked) {
          if (!root.compareShown) { return; }
          if (dyn) {
            delete dyn.compare;
            if (!Object.keys(dyn).length) { delete node.props.dyn; }
          }
          populateCompare(root);
          return;
        }
        root.querySelector('[data-compare-settings]').hidden = !!root.compareTextInputs;
        var saved = dyn && dyn.compare;
        var next = Object.assign({}, saved);
        var shown = root.compareShown || { fields: {}, spans: {} };
        var current = compareFields(root, saved);
        var changed = applyCompareEdits(next, shown.fields, current.fields);
        var spans = Object.assign(Object.create(null), saved && saved.spans);
        if (applyCompareEdits(spans, shown.spans, current.spans)) {
          if (Object.keys(spans).length) { next.spans = spans; }
          else { delete next.spans; }
          changed = true;
        }
        root.compareShown = current;
        if (!changed) { return; }
        node.props = node.props || {};
        node.props.dyn = dyn || {};
        node.props.dyn.compare = next;
      }
    });`,
};

// Gap-fix row 8. The operator selects words in the Text box and presses
// Highlight; the phrase is saved in a list (never typed markup in the text).
const highlight: DynInspectorGroup = {
  lane: "l3", key: "highlight", target: { kind: "component", forTypes: ["TextBlock"] },
  tab: "content", title: "Highlight",
  html: () => `
    <p class="form-hint">Select words in the Text box, then press Highlight. Bold words show in the theme colour you pick (Accent unless you pick another), struck-through words crossed out in its muted text colour, everywhere they appear. Used by Heading and Body text.</p>
    <div class="form-group lg-inspector-field">
      <label class="form-label" for="lg-l3-highlight-style">Style</label>
      <select class="form-input" id="lg-l3-highlight-style" data-l3-highlight-style>
        <option value="bold">Bold, accent colour</option>
        <option value="struck">Struck through</option>
      </select>
    </div>
    <div class="form-group lg-inspector-field" data-l3-highlight-colour-row>
      <label class="form-label" for="lg-l3-highlight-colour">Bold colour</label>
      <select class="form-input" id="lg-l3-highlight-colour" data-l3-highlight-colour>
        ${FUNNEL_TOKEN_ROLES.map(role => `<option value="${role}"${role === "accent" ? " selected" : ""}>${funnelTokenRoleLabel(role)}</option>`).join("")}
      </select>
    </div>
    <button class="btn btn-secondary btn-sm" type="button" data-l3-highlight-add>Highlight selected words</button>
    <p class="form-hint" data-l3-highlight-hint hidden>Select words in the Text box first.</p>
    <ul class="lg-l3-highlight-list" data-l3-highlight-list></ul>
    <input type="hidden" data-l3-highlight-words value="[]">
    <input type="hidden" data-l3-highlight-struck value="[]">
    <input type="hidden" data-l3-highlight-colours value="{}">`,
  script: `
    var highlightToken = ${SPAN_TOKEN_RE};
    // W3: two lists, bold words and struck-through words.
    function highlightWords(root, style) {
      return JSON.parse(root.querySelector('[data-l3-highlight-' + (style === 'struck' ? 'struck' : 'words') + ']').value || '[]');
    }
    // R3 N-1: a bold phrase may carry a theme colour role other than Accent.
    var highlightRoleLabels = ${JSON.stringify(Object.fromEntries(FUNNEL_TOKEN_ROLES.map(role => [role, funnelTokenRoleLabel(role)])))};
    function highlightColours(root) {
      return JSON.parse(root.querySelector('[data-l3-highlight-colours]').value || '{}');
    }
    function showColourRow(root) {
      root.querySelector('[data-l3-highlight-colour-row]').hidden =
        root.querySelector('[data-l3-highlight-style]').value === 'struck';
    }
    function showHighlights(root, words, changed, struck, colours) {
      var store = root.querySelector('[data-l3-highlight-words]');
      var struckStore = root.querySelector('[data-l3-highlight-struck]');
      var list = root.querySelector('[data-l3-highlight-list]');
      var panel = root.closest('[data-insp-entry="part-text"]');
      var table = panel && panel.querySelector('[data-insp-control="part-text/content/highlight-words/highlighted"] tbody');
      if (struck === undefined) { struck = highlightWords(root, 'struck'); }
      if (colours === undefined) { colours = highlightColours(root); }
      var kept = {};
      words.forEach(function (word) { if (colours[word]) { kept[word] = colours[word]; } });
      store.value = JSON.stringify(words);
      struckStore.value = JSON.stringify(struck);
      var colourStore = root.querySelector('[data-l3-highlight-colours]');
      colourStore.value = JSON.stringify(kept);
      if (!changed) {
        [store, struckStore, colourStore].forEach(function (input) { input.highlightShown = input.value; });
      }
      list.textContent = '';
      if (table) { list.hidden = true; table.textContent = ''; }
      function row(word, index, style) {
        var item = document.createElement(table ? 'tr' : 'li');
        var label = document.createElement(table ? 'td' : 'span');
        var remove = document.createElement('button');
        label.textContent = word;
        item.appendChild(label);
        var noteText = style === 'struck' ? 'struck through' : (kept[word] ? highlightRoleLabels[kept[word]] : '');
        if (table) {
          var how = document.createElement('td');
          how.textContent = style === 'struck' ? 'Struck through' : 'Bold, in colour';
          item.appendChild(how);
          var colour = document.createElement('td');
          colour.textContent = style === 'struck' ? '' : highlightRoleLabels[kept[word] || 'accent'];
          item.appendChild(colour);
        } else if (noteText) {
          var note = document.createElement('small');
          note.textContent = ' (' + noteText + ') ';
          item.appendChild(note);
        }
        remove.setAttribute('type', 'button');
        remove.className = 'btn btn-sm btn-outline';
        remove.textContent = 'Remove';
        remove.addEventListener('click', function () {
          var bold = highlightWords(root, 'bold');
          var crossed = highlightWords(root, 'struck');
          (style === 'struck' ? crossed : bold).splice(index, 1);
          showHighlights(root, bold, true, crossed, kept);
        });
        (table ? label : item).appendChild(remove);
        (table || list).appendChild(item);
      }
      words.forEach(function (word, index) { row(word, index, 'bold'); });
      struck.forEach(function (word, index) { row(word, index, 'struck'); });
      if (changed) { store.dispatchEvent(new Event('change', { bubbles: true })); }
    }
    function selectedWords(field) {
      var text = field ? field.value : '';
      var start = field ? field.selectionStart : 0;
      var end = field ? field.selectionEnd : 0;
      var token = new RegExp(highlightToken.source, 'g');
      var match;
      // A selection never cuts a picked variable in half.
      while ((match = token.exec(text))) {
        var tokenEnd = match.index + match[0].length;
        if (start > match.index && start < tokenEnd) { start = match.index; }
        if (end > match.index && end < tokenEnd) { end = tokenEnd; }
      }
      while (start < end && /\\s/.test(text.charAt(start))) { start++; }
      while (end > start && /\\s/.test(text.charAt(end - 1))) { end--; }
      return text.slice(start, end);
    }
    window.__LG_STUDIO_DYN__.group('highlight', {
      populate: function (node, root) {
        var saved = node.props && node.props.dyn && node.props.dyn.highlight;
        root.querySelector('[data-l3-highlight-hint]').hidden = true;
        showHighlights(root, saved && saved.words ? saved.words.slice() : [], false,
          saved && saved.struck ? saved.struck.slice() : [], saved && saved.colours ? JSON.parse(JSON.stringify(saved.colours)) : {});
        showColourRow(root);
        var add = root.querySelector('[data-l3-highlight-add]');
        if (add.getAttribute('data-bound') === null) {
          add.setAttribute('data-bound', '');
          root.querySelector('[data-l3-highlight-style]').addEventListener('change', function () { showColourRow(root); });
          add.addEventListener('click', function () {
            var panel = root.closest('[data-insp-entry="part-text"]');
            var field = panel ? panel.querySelector('[data-insp-control="part-text/content/text"] textarea')
              : document.getElementById('lg-content-text');
            var word = selectedWords(field);
            var hint = root.querySelector('[data-l3-highlight-hint]');
            hint.hidden = word !== '';
            if (!word) { return; }
            var struck = root.querySelector('[data-l3-highlight-style]').value === 'struck';
            var words = highlightWords(root, 'bold');
            var crossed = highlightWords(root, 'struck');
            var colours = highlightColours(root);
            var target = struck ? crossed : words;
            if (target.indexOf(word) === -1) { target.push(word); }
            if (!struck) {
              var role = root.querySelector('[data-l3-highlight-colour]').value;
              if (role && role !== 'accent') { colours[word] = role; } else { delete colours[word]; }
            }
            showHighlights(root, words, true, crossed, colours);
          });
        }
      },
      collect: function (node, root) {
        var dyn = node.props && node.props.dyn;
        var next = Object.assign({}, dyn && dyn.highlight);
        var changed = false;
        ['words', 'struck', 'colours'].forEach(function (key) {
          var input = root.querySelector('[data-l3-highlight-' + key + ']');
          if (input.value === input.highlightShown) { return; }
          var value = JSON.parse(input.value);
          if (Object.keys(value).length) { next[key] = value; }
          else { delete next[key]; }
          input.highlightShown = input.value;
          changed = true;
        });
        if (!changed) { return; }
        if ((next.words && next.words.length) || (next.struck && next.struck.length)) {
          node.props = node.props || {};
          node.props.dyn = dyn || {};
          node.props.dyn.highlight = next;
        } else if (dyn) {
          delete dyn.highlight;
          if (!Object.keys(dyn).length) { delete node.props.dyn; }
        }
      }
    });`,
};

// Gap-fix row 14: "Shorten long text with More / Less".
const clamp: DynInspectorGroup = {
  lane: "l3", key: "clamp", target: { kind: "component", forTypes: ["TextBlock"] },
  tab: "content", title: "Shorten long text",
  html: () => `
    <div class="form-group lg-inspector-field">
      <label class="lg-check"><input type="checkbox" data-l3-clamp-on /> Shorten long text with More / Less</label>
    </div>
    <div data-l3-clamp-settings hidden>
      <div class="form-group lg-inspector-field">
        <label class="form-label" for="lg-l3-clamp-max">Shorten after</label>
        <input class="form-input" id="lg-l3-clamp-max" type="number" min="1" max="2000" step="1" value="3" />
      </div>
      <div class="form-group lg-inspector-field">
        <label class="form-label" for="lg-l3-clamp-unit">Count by</label>
        <select class="form-input" id="lg-l3-clamp-unit">
          <option value="lines">Lines</option>
          <option value="characters">Characters</option>
        </select>
      </div>
      <div class="form-group lg-inspector-field">
        <label class="form-label" for="lg-l3-clamp-more">More label</label>
        <input class="form-input" id="lg-l3-clamp-more" type="text" maxlength="40" placeholder="more" />
      </div>
      <div class="form-group lg-inspector-field">
        <label class="form-label" for="lg-l3-clamp-less">Less label</label>
        <input class="form-input" id="lg-l3-clamp-less" type="text" maxlength="40" placeholder="less" />
      </div>
    </div>`,
  script: `${catalogueDetails}
    var clampDetails = [
      { path: 'content/shorten-long-text/shorten-after', selector: '#lg-l3-clamp-max' },
      { path: 'content/shorten-long-text/count-by', selector: '#lg-l3-clamp-unit', choices: { Lines: 'lines', Characters: 'characters' } },
      { path: 'content/shorten-long-text/more-label', selector: '#lg-l3-clamp-more' },
      { path: 'content/shorten-long-text/less-label', selector: '#lg-l3-clamp-less' }
    ];
    function clampFields(root) {
      return {
        on: root.querySelector('[data-l3-clamp-on]'), settings: root.querySelector('[data-l3-clamp-settings]'),
        max: root.querySelector('#lg-l3-clamp-max'), unit: root.querySelector('#lg-l3-clamp-unit'),
        more: root.querySelector('#lg-l3-clamp-more'), less: root.querySelector('#lg-l3-clamp-less')
      };
    }
    window.__LG_STUDIO_DYN__.group('clamp', {
      populate: function (node, root) {
        var saved = node.props && node.props.dyn && node.props.dyn.clamp;
        var f = clampFields(root);
        f.on.checked = !!saved;
        f.settings.hidden = !saved;
        f.max.value = saved && saved.max != null ? saved.max : 3;
        f.unit.value = saved && saved.unit === 'characters' ? 'characters' : 'lines';
        f.more.value = (saved && saved.more) || '';
        f.less.value = (saved && saved.less) || '';
        root.clampShown = { on: f.on.checked, max: f.max.value, unit: f.unit.value, more: f.more.value, less: f.less.value };
        syncDetails(root, clampDetails, !!saved, true);
      },
      collect: function (node, root) {
        var f = clampFields(root);
        var dyn = node.props && node.props.dyn;
        var shown = root.clampShown;
        var saved = dyn && dyn.clamp;
        syncDetails(root, clampDetails, f.on.checked, false);
        f.settings.hidden = !f.on.checked;
        if (!f.on.checked) {
          if (shown.on && dyn) {
            delete dyn.clamp;
            if (!Object.keys(dyn).length) { delete node.props.dyn; }
          }
          shown.on = false;
          return;
        }
        var starting = !shown.on && !saved;
        var changed = !shown.on;
        var next = Object.assign({}, saved);
        ['max', 'unit', 'more', 'less'].forEach(function (key) {
          var value = f[key].value;
          if (!starting && value === shown[key]) { return; }
          shown[key] = value;
          changed = true;
          if (key === 'max') { next.max = Math.max(1, Math.round(Number(value)) || 3); }
          else if (value === '' || (key === 'unit' && value === 'lines')) { delete next[key]; }
          else { next[key] = value; }
        });
        shown.on = true;
        if (!changed) { return; }
        node.props = node.props || {};
        node.props.dyn = dyn || {};
        node.props.dyn.clamp = next;
      }
    });`,
};

// W3: Body text "List with icons": each line gets a tick in the theme's
// success or accent colour in front.
const iconList: DynInspectorGroup = {
  lane: "l3", key: "icon_list", target: { kind: "component", forTypes: ["TextBlock"] },
  tab: "content", title: "List with icons",
  html: () => `
    <div class="form-group lg-inspector-field">
      <label class="lg-check"><input type="checkbox" data-l3-icon-list-on /> Show as a list with icons</label>
      <p class="form-hint">Body text only. Each line gets a tick in front. Put Body texts one under another for a longer list.</p>
    </div>
    <div class="form-group lg-inspector-field" data-l3-icon-list-settings hidden>
      <label class="form-label" for="lg-l3-icon-list-colour">Icon colour</label>
      <select class="form-input" id="lg-l3-icon-list-colour">
        <option value="success">Success colour</option>
        <option value="accent">Accent colour</option>
      </select>
    </div>`,
  script: `
    window.__LG_STUDIO_DYN__.group('icon_list', {
      populate: function (node, root) {
        var saved = node.props && node.props.dyn && node.props.dyn.icon_list;
        root.querySelector('[data-l3-icon-list-on]').checked = !!saved;
        root.querySelector('[data-l3-icon-list-settings]').hidden = !saved;
        var colour = root.querySelector('#lg-l3-icon-list-colour');
        var kept = colour.querySelector('[data-l3-icon-colour-kept]');
        if (kept) { colour.removeChild(kept); }
        var role = saved && saved.colour !== undefined ? saved.colour : 'success';
        if (role !== 'success' && role !== 'accent') {
          kept = colour.querySelector('option').cloneNode(false);
          kept.value = 'kept';
          kept.textContent = 'Custom (kept)';
          kept.setAttribute('title', typeof role === 'string' ? role : JSON.stringify(role));
          kept.setAttribute('disabled', '');
          kept.setAttribute('data-l3-icon-colour-kept', '');
          colour.appendChild(kept);
          role = kept.value;
        }
        colour.value = role;
        root.iconListShown = { on: !!saved, colour: colour.value };
      },
      collect: function (node, root) {
        var on = root.querySelector('[data-l3-icon-list-on]').checked;
        var colour = root.querySelector('#lg-l3-icon-list-colour').value;
        var dyn = node.props && node.props.dyn;
        root.querySelector('[data-l3-icon-list-settings]').hidden = !on;
        var shown = root.iconListShown;
        if (on === shown.on && colour === shown.colour) { return; }
        root.iconListShown = { on: on, colour: colour };
        if (!on) {
          if (dyn) {
            delete dyn.icon_list;
            if (!Object.keys(dyn).length) { delete node.props.dyn; }
          }
          return;
        }
        var saved = dyn && dyn.icon_list;
        var next = Object.assign({}, saved);
        if (colour !== shown.colour || !saved) {
          if (colour === 'accent') { next.colour = colour; }
          else { delete next.colour; }
        }
        node.props = node.props || {};
        node.props.dyn = dyn || {};
        node.props.dyn.icon_list = next;
      }
    });`,
};

// R5-D2 (conductor ruling C-5): the Text part's Background. Soft pill stores the soft box
// and its pill shape in one change, None removes both, so a shape is never stored alone
// (public/leadgen/dynamic/l3/options.ts:863-871). An unchanged choice writes nothing.
const textBox: DynInspectorGroup = {
  lane: "l3", key: "text_look", target: { kind: "component", forTypes: ["TextBlock"] },
  tab: "style", title: "Background",
  // X5: the full editor's control; the classic Studio keeps its bytes (slots.ts v2Only).
  v2Only: true,
  html: () => `
    <div class="form-group lg-inspector-field" role="radiogroup" aria-label="Background">
      <label><input type="radio" name="lg-l3-text-box" data-l3-text-box value="none" /> None</label>
      <label><input type="radio" name="lg-l3-text-box" data-l3-text-box value="box" /> Soft box in a theme colour</label>
      <label><input type="radio" name="lg-l3-text-box" data-l3-text-box value="pill" /> Soft pill in a theme colour</label>
      <p class="form-help" data-l3-text-box-help>Uses the Brand colour as a light tint over the card colour.</p>
    </div>`,
  // R5-REV-B: options.ts textLookOption paints the soft box with the Brand role (cardTint("brand_primary")), so the
  // help says Brand. In the V2 inspector this line replaces the catalogue note under Background (one help line).
  script: `
    var SOFT_BOX = 'soft_box_theme_colour';
    // R5-REV-B: in the V2 inspector the catalogue's Box shape row is pending (a shape alone fails validation);
    // Soft pill above already picks the shape, so that row is not drawn beside these choices.
    function hidePendingBoxShape(root) {
      if (!root.hasAttribute('data-insp-widget-slot')) { return; }
      var panel = root.closest('[data-insp-entry]');
      var row = panel && panel.querySelector('[data-insp-control="part-text/style/box-shape"]');
      if (row && row.hasAttribute('data-insp-pending')) { row.hidden = true; }
    }
    function hideCatalogueBoxNote(root) {
      if (!root.hasAttribute('data-insp-widget-slot')) { return; }
      var host = root.closest('[data-insp-control]');
      var note = host && host.nextElementSibling;
      if (note && note.classList.contains('lg-insp-note')) { note.hidden = true; }
    }
    function textBoxShown(node) {
      var look = node.props && node.props.dyn && node.props.dyn.text_look;
      var background = look && look.background;
      if (background === undefined || background === 'none') { return 'none'; }
      if (background !== SOFT_BOX) { return ''; }
      return look.box_shape === 'pill' ? 'pill' : 'box';
    }
    window.__LG_STUDIO_DYN__.group('text_look', {
      populate: function (node, root) {
        var shown = textBoxShown(node);
        root.querySelectorAll('[data-l3-text-box]').forEach(function (radio) { radio.checked = radio.value === shown; });
        root.l3TextBoxShown = shown;
        hideCatalogueBoxNote(root);
        hidePendingBoxShape(root);
      },
      collect: function (node, root) {
        var picked = '';
        root.querySelectorAll('[data-l3-text-box]').forEach(function (radio) { if (radio.checked) { picked = radio.value; } });
        if (!picked || picked === root.l3TextBoxShown) { return; }
        root.l3TextBoxShown = picked;
        var dyn = node.props && node.props.dyn;
        var look = dyn && dyn.text_look;
        if (picked === 'none') {
          if (!look) { return; }
          var rest = Object.assign({}, look);
          delete rest.background;
          delete rest.box_shape;
          if (Object.keys(rest).length) { dyn.text_look = rest; }
          else {
            delete dyn.text_look;
            if (!Object.keys(dyn).length) { delete node.props.dyn; }
          }
          return;
        }
        var next = Object.assign({}, look, { background: SOFT_BOX });
        if (picked === 'pill') { next.box_shape = 'pill'; }
        else { delete next.box_shape; }
        node.props = node.props || {};
        node.props.dyn = dyn || {};
        node.props.dyn.text_look = next;
      }
    });`,
};

export const textImageGroups: DynInspectorGroup[] = [countUp, media, compare, highlight, clamp, iconList, textBox];
