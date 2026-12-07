import { L3_IMAGE_TYPES, L3_TEXT_TYPES } from "../../../../public/leadgen/dynamic/l3/options";
import { SPAN_TOKEN_RE } from "../../../../public/leadgen/dynamic/shared/variables";
import type { DynInspectorGroup } from "../slots";
import { renderVarPickerButton, VAR_PICKER_SCRIPT } from "../var-picker";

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
    </div>`,
  script: `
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
        root.querySelector('[type="checkbox"]').checked = !!saved;
        countUpNumbers(root, !!saved, function (key, input, fallback) {
          input.value = saved && saved[key] != null ? saved[key] : fallback;
        });
      },
      collect: function (node, root) {
        var enabled = root.querySelector('[type="checkbox"]').checked;
        var dyn = node.props && node.props.dyn;
        var saved = dyn && dyn.count_up;
        var next = {};
        countUpNumbers(root, enabled, function (key, input, fallback) {
          var value = Number(input.value);
          if (input.value !== '' && (value !== fallback || (saved && key in saved))) {
            next[key] = value;
          }
        });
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
  script: `
    function mediaKind(root, selected) {
      var radios = root.querySelectorAll('[type="radio"]');
      var kind = 'picture';
      for (var i = 0; i < radios.length; i++) {
        var radio = radios[i];
        if (selected) { radio.checked = radio.value === selected; }
        if (radio.checked) { kind = radio.value; }
      }
      root.querySelector('[data-video-settings]').hidden = kind !== 'video';
      return kind;
    }
    function populateVideoFields(root, saved) {
      var file = root.querySelector('#lg-l3-video-file');
      file.value = saved.video || '';
      root.querySelector('[type="checkbox"]').checked = saved.loop !== false;
      return file;
    }
    window.__LG_STUDIO_DYN__.group('media', {
      populate: function (node, root) {
        var saved = (node.props && node.props.dyn && node.props.dyn.media) || {};
        mediaKind(root, saved.kind || 'picture');
        var file = populateVideoFields(root, saved);
        root.querySelector('button').onclick = function () {
          openMediaPicker({
            input: file,
            onpick: function () { file.dispatchEvent(new Event('change', { bubbles: true })); }
          });
        };
      },
      collect: function (node, root) {
        var kind = mediaKind(root);
        var dyn = node.props && node.props.dyn;
        var saved = dyn && dyn.media;
        var next = saved && saved.kind === kind ? saved : { kind: kind };
        if (kind === 'video') {
          next.video = root.querySelector('#lg-l3-video-file').value;
          var loop = root.querySelector('[type="checkbox"]').checked;
          if (!loop || next.loop !== undefined) { next.loop = loop; }
        } else {
          populateVideoFields(root, next);
        }
        if (kind === 'picture') {
          if (dyn) {
            delete dyn.media;
            if (!Object.keys(dyn).length) { delete node.props.dyn; }
          }
          return;
        }
        node.props = node.props || {};
        node.props.dyn = dyn || {};
        node.props.dyn.media = next;
      }
    });`,
};

const compareLabels = {
  left_caption: "Left caption", left_label: "Left label",
  right_caption: "Right caption", right_label: "Right label",
};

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
    function populateCompare(root, saved) {
      root.querySelector('[value="single"]').checked = !saved;
      root.querySelector('[value="compare"]').checked = !!saved;
      root.querySelector('[data-compare-settings]').hidden = !saved;
      var file = root.querySelector('#lg-l3-compare-right');
      file.value = saved ? saved.right : '';
      root.querySelector('#lg-l3-compare-start').value = saved && saved.start != null ? saved.start : 50;
      Array.prototype.forEach.call(root.querySelectorAll('[data-compare-text]'), function (input) {
        var key = input.getAttribute('data-compare-text');
        var text = (saved && saved[key]) || '';
        input.value = singleLine(text);
        setFieldSpans(input, fieldSpans(text, saved && saved.spans));
      });
      return file;
    }
    function sameSpan(first, second) {
      return first && second && first.var === second.var && first.format === second.format;
    }
    function collectCompareText(root, saved, next) {
      var spans = Object.create(null);
      var known = Object.create(null);
      var stored = (saved && saved.spans) || {};
      Object.keys(stored).forEach(function (key) { known[key] = stored[key]; });
      var allText = '';
      var fields = Array.prototype.map.call(root.querySelectorAll('[data-compare-text]'), function (input) {
        var name = input.getAttribute('data-compare-text');
        var original = saved && saved[name];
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
        if (text || (saved && saved[field.name] === '')) { next[field.name] = text; }
      });
      if (Object.keys(spans).length || (saved && saved.spans && !Object.keys(saved.spans).length)) {
        next.spans = spans;
      }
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
          if (dyn) {
            delete dyn.compare;
            if (!Object.keys(dyn).length) { delete node.props.dyn; }
          }
          populateCompare(root);
          return;
        }
        root.querySelector('[data-compare-settings]').hidden = false;
        var saved = dyn && dyn.compare;
        var next = { right: root.querySelector('#lg-l3-compare-right').value };
        var start = root.querySelector('#lg-l3-compare-start').value;
        if (start !== '' && (Number(start) !== 50 || (saved && saved.start !== undefined))) {
          next.start = Number(start);
        }
        collectCompareText(root, saved, next);
        node.props = node.props || {};
        node.props.dyn = dyn || {};
        node.props.dyn.compare = next;
      }
    });`,
};

export const textImageGroups: DynInspectorGroup[] = [countUp, media, compare];
