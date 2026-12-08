import { DEFAULT_MISMATCH_TEXT, defaultShortText, SHORT_TEXT_TEMPLATE } from "../../../../public/leadgen/dynamic/l2/shared/secret-rules";
import { L2_KEYS } from "../../../../public/leadgen/dynamic/l2/shared/types";
import type { DynInspectorGroup } from "../slots";

const firstMinimum = 8;
const studioGlobal = "__LG_STUDIO_DYN__";

function html(): string {
  return `
    <label class="form-label"><input type="checkbox" data-l2="hidden-on"> Hide what the visitor types (passwords)</label>
    <p class="form-help" data-l2="hidden-required" role="status" hidden>Turn off Required for this question — hidden typing checks its own answer.</p>
    <div data-l2="hidden-settings" hidden>
      <label class="form-label"><input type="checkbox" data-l2="hidden-reveal"> Show a show/hide button</label>
      <label class="form-label">At least <input class="form-input" type="number" data-l2="hidden-min" min="1" max="64" step="1" value="${firstMinimum}" placeholder="${firstMinimum}"> characters</label>
      <label class="form-label">Must match
        <select class="form-select" data-l2="hidden-match"><option value="">No other field</option></select>
      </label>
      <p class="form-help" data-l2="hidden-match-missing" hidden>The saved field is unavailable here. Choose another field or "No other field" to change it.</p>
      <label class="form-label">Message when they don't match
        <input class="form-input" type="text" data-l2="hidden-mismatch-text" placeholder="${DEFAULT_MISMATCH_TEXT}">
      </label>
      <label class="form-label">Message when it is too short
        <input class="form-input" type="text" data-l2="hidden-short-text" placeholder="${defaultShortText(firstMinimum)}">
      </label>
    </div>
    <p class="form-help">What the visitor types here is never saved or sent. Only "set password" and "copy a value" on the same visit can use it.</p>`;
}

const script = `
  function field(root, name) {
    return root.querySelector('[data-l2="hidden-' + name + '"]');
  }

  function showSettings(root, enabled, node) {
    field(root, 'settings').hidden = !enabled;
    field(root, 'required').hidden = !(enabled && node.required === true);
    var min = field(root, 'min').value || '${firstMinimum}';
    field(root, 'short-text').setAttribute('placeholder', Number(min) === 1 ? ${JSON.stringify(defaultShortText(1))} :
      ${JSON.stringify(SHORT_TEXT_TEMPLATE)}.replace('{min}', min));
  }

  function answerName(question) {
    var key = typeof question.question_key === 'string' ? question.question_key.trim() : '';
    if (key) { return key; }
    var id = typeof question.question_id === 'string' ? question.question_id : '';
    return /^[A-Za-z0-9_-]{1,62}$/.test(id) ? 'q_' + id : '';
  }

  function populateMatches(root, node, selected) {
    var select = field(root, 'match');
    select.querySelectorAll('option').forEach(function (option) {
      if (option.value) { select.removeChild(option); }
    });
    var headline = currentHeadlineText();
    var labels;
    var own = answerName(node);
    walkTree(state.content.components, 1, function (other) {
      // A question without its own key is matched by its question id, as answers are.
      var key = answerName(other);
      if (other === node || other.type !== 'FreeTextQuestion' || !key || key === own ||
          !other.props || !other.props.dyn || !other.props.dyn.hidden_typing) { return; }
      labels = labels || sectionFieldLabels(internalFieldsOf(), headline);
      var label = other.label || labels[other.internal_field] || other.props.label || headline || typeLabel(other.type);
      appendOption(select, key, label);
    });
    select.value = selected || '';
    field(root, 'match-missing').hidden = !selected || select.value === selected;
  }

  function populate(node, root) {
    var dyn = node.props && node.props.dyn || {};
    var enabled = dyn.hidden_typing !== undefined;
    var saved = dyn.hidden_typing || {};
    field(root, 'on').checked = enabled;
    field(root, 'reveal').checked = saved.show_hide === true;
    // The worker gives an existing hidden field with no explicit minimum one character.
    field(root, 'min').value = String(saved.min_length ?? (enabled ? 1 : ${firstMinimum}));
    field(root, 'mismatch-text').value = saved.mismatch_text || '';
    field(root, 'short-text').value = saved.short_text || '';
    populateMatches(root, node, saved.must_match);
    showSettings(root, enabled, node);
  }

  function setText(config, key, value) {
    if (value === (config[key] || '')) { return; }
    if (value) { config[key] = value; } else { delete config[key]; }
  }

  function collect(node, root) {
    var enabled = field(root, 'on').checked;
    showSettings(root, enabled, node);
    var dyn = node.props && node.props.dyn;
    if (!enabled) {
      if (dyn) { delete dyn.hidden_typing; delete dyn.secret; }
      return;
    }

    node.props = node.props || {};
    dyn = node.props.dyn = dyn || {};
    var saved = dyn.hidden_typing;
    var config = saved || {};
    var min = field(root, 'min').value;
    var minimum = min === '' ? ${firstMinimum} : Number(min);
    if (!saved || minimum !== (saved.min_length ?? 1)) { config.min_length = minimum; }
    if (field(root, 'reveal').checked) { config.show_hide = true; } else { delete config.show_hide; }
    // An existing match can point into another section. Only an actual selection
    // changes it. The explicit "No other field" option has index zero.
    var match = field(root, 'match');
    if (match.selectedIndex !== -1) { setText(config, 'must_match', match.value); }
    field(root, 'match-missing').hidden = !config.must_match || match.value === config.must_match;
    setText(config, 'mismatch_text', field(root, 'mismatch-text').value);
    setText(config, 'short_text', field(root, 'short-text').value);
    dyn.hidden_typing = config;
    dyn.secret = true;
  }

  window.${studioGlobal}.group(${JSON.stringify(L2_KEYS.hidden)}, { populate: populate, collect: collect });`;

export const groups: DynInspectorGroup[] = [{
  lane: "l2",
  key: L2_KEYS.hidden,
  target: { kind: "component", forTypes: ["FreeTextQuestion"] },
  tab: "content",
  title: "Hidden typing",
  html,
  script,
}];
