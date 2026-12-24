import { embedFn } from "../../../embed-fn";
import { VALUES_WIDGET_SCRIPT } from "../../../../../public/leadgen/dynamic/r6-p15/values-editor";
import { BOARD_AB_SCRIPT } from "../../../../../public/leadgen/dynamic/r6-p15/board-ab-editor";
import { jsonForScriptTag } from "../../../dynamic/l11/connectors-ui";
import { registerInspectorWidget } from "../../adapter";
import { CATALOGUE } from "../../catalogue.generated";
import { asksFirst, changesWaiting, checkLists, fixMode, lockedFields, sourceSwitch, unlock } from "../../spec/screens-engine";
import { sectionThemeLinksScript } from "../../../../../public/leadgen/dynamic/r6-p15/section-theme-links";
import { nativeQuotePanelsScript } from "../../../../../public/leadgen/dynamic/r6-p15/native-quote-panels";

export function runCheckFix(mode: string, target: { focus(): void; click(): void }, tab?: { click(): void }) {
  if (mode === "manual") {
    if (tab) tab.click();
    target.focus();
  } else target.click();
}

function inspectorScreenScript(): string {
  // A catalogue without the Existing funnels screen (an inspector page built for other entries) lists no guarded rows.
  const guarded = CATALOGUE.find(entry => entry.id === "existing-funnels")?.controls.find(control => control.id === asksFirst);
  const guardRows = ((guarded?.drawn as { items?: string[] } | undefined)?.items ?? []).map(item => [item]);

  return `
  var inspector = window.__LG_INSPECTOR__;
  var selectedFields = [], picker, reviewedRows = new WeakMap();
  function field(id) { return document.querySelector('[data-insp-control="' + id + '"]'); }
  function lockFields(nodes) {
    var result = [];
    function visit(node) {
      var question = node.question_id;
      function add(name, value, label, row) {
        if (question && value !== undefined && value !== null && value !== '') {
          result.push({ question: question, name: name, value: row ? String(value) : value, label: label, row: row });
        }
      }
      if (node.question_key) add('question_key', node.question_key, 'Question name');
      add('internal_field', node.internal_field, 'Answer key');
      var answers = node.choices || [], others = node.props && node.props.other && node.props.other.choices || [];
      var counts = { value: new Map(), analytics_id: new Map() };
      answers.concat(others).forEach(function (choice) {
        Object.keys(counts).forEach(function (key) {
          var literal = String(choice[key]);
          counts[key].set(literal, (counts[key].get(literal) || 0) + 1);
        });
      });
      [answers, others].forEach(function (list, group) {
        list.forEach(function (choice, index) {
          Object.keys(counts).forEach(function (key) {
            add(key, choice[key], key === 'value' ? 'Saved answer value' : 'Analytics name', {
              kind: group ? 'other' : 'choice', index: index, choice: choice, literal: choice[key],
              repeated: counts[key].get(String(choice[key])) > 1
            });
          });
        });
      });
      (node.children || []).forEach(visit);
    }
    nodes.forEach(visit);
    return result;
  }

  inspector.widget('r6-p15', {
    populate: function (record, slot, ctx) {
      var state = inspector.studio && inspector.studio.state && inspector.studio.state();
      var content = state && state.content || record.content;
      var before = picker && selectedFields[Number(picker.value)];
      selectedFields = lockFields(content && content.components || []);
      var line = document.createElement('span');
      var select = document.createElement('select');
      select.className = 'form-select';
      select.setAttribute('aria-label', 'Protected answer field');
      selectedFields.forEach(function (item, i) {
        var option = document.createElement('option');
        option.value = String(i);
        var row = item.row;
        var name = row && row.repeated ? (row.kind === 'other' ? 'Other answer ' : 'Answer ') + (row.index + 1)
          + (row.choice.label ? ' · ' + row.choice.label : '') + ' · ' : '';
        option.textContent = item.label + ' · ' + item.question + ' · ' + name + item.value;
        select.appendChild(option);
      });
      var index = before && selectedFields.findIndex(function (item) {
        return item.question === before.question && item.name === before.name && item.value === before.value &&
          (!item.row || before.row && item.row.kind === before.row.kind && item.row.index === before.row.index);
      });
      select.value = String(index >= 0 ? index : 0);
      picker = select;
      function status() {
        var item = selectedFields[Number(select.value)];
        var inputs = item && item.row && reviewedRows.get(item.row.choice);
        var reviewed = inputs && inputs[item.name];
        var locked = item && ctx.live && (reviewed ? reviewed.disabled : inspector.lock.isLocked(item.question, item.name, item.value));
        line.textContent = !item ? 'This section has no saved answer fields.' : locked ? 'Locked' : 'Unlocked';
        var button = field(${jsonForScriptTag(unlock)}).querySelector('button');
        if (button) button.disabled = !locked;
      }
      select.addEventListener('change', status);
      slot.textContent = '';
      if (selectedFields.length) slot.appendChild(select);
      slot.appendChild(line);
      status();
      slot.refreshLock = status;
    }
  });
  inspector.action('unlock-selected-field', function () {
    var item = picker && selectedFields[Number(picker.value)];
    if (!item || !inspector.lock) return;
    if (item.row && item.row.repeated) {
      // The lock API requires a bound row for equal literals. Let the native answer cell
      // perform its own usage check, grant and stale-selection checks on the real choice.
      var row = item.row, studio = inspector.studio;
      studio.select(item.question);
      var node = studio.selected();
      if (!node || node.question_id !== item.question) return;
      var choices = row.kind === 'choice' ? node.choices : node.props && node.props.other && node.props.other.choices;
      if (!choices || choices[row.index] !== row.choice || row.choice[item.name] !== row.literal) return;
      var panel = Array.prototype.find.call(document.querySelectorAll('[data-insp-entry]'), function (entry) { return !entry.hidden; });
      if (!panel) return;
      var rows = panel.querySelectorAll('[data-insp-widget-slot="answers-table"] [data-' + row.kind + '-row]');
      var editorRow = rows[row.index], input = editorRow && editorRow.querySelector('[data-' + row.kind + '-field="' + item.name + '"]');
      if (!input) return;
      var tab = input.closest('[data-insp-tab]');
      if (tab && studio.openTab) studio.openTab(tab.getAttribute('data-insp-tab'));
      for (var ancestor = input.parentNode; ancestor && ancestor !== panel; ancestor = ancestor.parentNode) {
        if (ancestor.tagName === 'DETAILS') ancestor.open = true;
      }
      var inputs = reviewedRows.get(row.choice) || {};
      inputs[item.name] = input;
      reviewedRows.set(row.choice, inputs);
      var target = input.closest('[data-choice-cell]').querySelector('[data-insp-lock] button');
      if (target) target.click(); else input.focus();
      return;
    }
    inspector.lock.unlock(item.question, item.name, item.value).then(function () {
      var slot = field(${jsonForScriptTag(lockedFields)}).querySelector('[data-insp-widget-slot]');
      if (slot.refreshLock) slot.refreshLock();
    });
  });
  inspector.action('show-setting-sources', function () {
    var toggle = field(${jsonForScriptTag(sourceSwitch)}).querySelector('input');
    inspector.showSources(toggle.checked);
  });
  inspector.readonly(${jsonForScriptTag(asksFirst)}, function () { return { rows: ${jsonForScriptTag(guardRows)} }; });
  var summary = document.querySelector('[data-insp-changes]');
  function changes() {
    var rows = summary ? Array.prototype.map.call(summary.querySelectorAll('li'), function (row) {
      var status = row.querySelector('span');
      return [row.childNodes[0].textContent.trim(), status ? status.textContent : ''];
    }) : [];
    return { rows: rows };
  }
  inspector.readonly(${jsonForScriptTag(changesWaiting)}, changes);
  // Mirror the engine's published summary. Subscribing to draft collection changes
  // when part widgets are collected and can consume an error before the operator saves.
  var existingPanel = document.querySelector('[data-insp-entry="existing-funnels"]');
  if (existingPanel && summary && typeof MutationObserver === 'function') {
    new MutationObserver(function () {
      if (!existingPanel.hidden) inspector.readonly(${jsonForScriptTag(changesWaiting)}, changes);
    }).observe(summary, { childList: true });
  }
  ${sectionThemeLinksScript}
  var editor = document.getElementById('lg-quote-editor');
  if (!editor) return;
  ${nativeQuotePanelsScript}
  var issuePanel = document.getElementById('lg-preflight-panel');
  var panel = document.querySelector('[data-insp-entry="fn-check"]');
  if (!panel || !issuePanel) return;
  var url = '/api/admin/leadgen/dyn/r6-p15/quotes/' + encodeURIComponent(editor.getAttribute('data-quote-public-id')) + '/check-preference';
  function request(options) {
    // Its save runs in the page's one queue, so it must end there as well.
    return (inspector.lookSaves ? inspector.lookSaves.fetch(url, options) : fetch(url, options)).then(function (reply) {
      if (!reply.ok) throw new Error('Could not ' + (options ? 'save' : 'load') + ' the fix preference.');
      return reply.json();
    });
  }
  inspector.records('quote-area:check_preferences', {
    label: 'Check before publishing', read: function () { return request(); },
    write: function (record, paths) {
      if (paths.indexOf('fix_mode') < 0) return;
      return request({ method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fix_mode: record.fix_mode === undefined ? null : record.fix_mode }) });
    }
  });

  // The activation panel is rendered by the publish preflight and repainted by its save handlers.
  // Preserve its wording, severities and every fix target when the verdict changes.
  var lists = ${jsonForScriptTag(checkLists)};
  var empty = { blocks: 'No publishing blocks.', payments: 'No payment issues.', warnings: 'No warnings.',
    timer: 'No timer discount is waiting for a timer.', live: 'No live funnel changes to review.' };
  function refreshVerdict() {
    if (panel.hidden) return;
    var groups = { blocks: [], payments: [], warnings: [], timer: [], live: [] };
    Array.prototype.forEach.call(issuePanel.querySelectorAll('[data-preflight-code], [data-problem-severity]'), function (row) {
      (row.hasAttribute('data-preflight-code') || row.getAttribute('data-problem-severity') === 'error'
        ? groups.blocks : groups.warnings).push(row);
      var path = (row.getAttribute('data-problem-path') || '').split('.');
      if (path[0] !== 'activation' || path[1] !== 'check') return;
      if (['payment_keys', 'provider_id', 'price_list_coupon', 'email_before_checkout', 'email_identity_before_checkout', 'nothing_after_payment'].indexOf(path[2]) >= 0) groups.payments.push(row);
      if (path[2] === 'timer_waiting') groups.timer.push(row);
      if (path[2] === 'live_change') groups.live.push(row);
    });
    Object.keys(lists).forEach(function (group) {
      var list = field(lists[group]).querySelector('ul');
      list.textContent = '';
      function item(text) {
        var li = document.createElement('li');
        li.textContent = text;
        list.appendChild(li);
        return li;
      }
      if (!groups[group].length) item(issuePanel.getAttribute('data-preflight-state') === 'unknown'
        ? 'The publish check has not returned a result.' : empty[group]);
      groups[group].forEach(function (row) {
        var message = row.querySelector('.lg-problem-msg') || row.querySelector('span');
        var li = item(message ? message.textContent : row.textContent);
        Array.prototype.forEach.call(row.querySelectorAll('a, button'), function (target) {
          var button = document.createElement('button');
          button.type = 'button';
          button.className = 'btn btn-sm btn-outline';
          button.textContent = target.textContent;
          button.addEventListener('click', function () {
            var choice = field(${jsonForScriptTag(fixMode)}).querySelector('[data-insp-option="Never automatic"]');
            var manual = choice && choice.getAttribute('aria-pressed') === 'true';
            (${embedFn(runCheckFix)})(manual ? 'manual' : 'click', target, editor.querySelector('[data-tab="activation"]'));
          });
          li.appendChild(button);
        });
      });
    });
  }
  inspector.on('populate', refreshVerdict);
  if (typeof MutationObserver === 'function') new MutationObserver(refreshVerdict).observe(issuePanel, { childList: true, subtree: true });
`;

}

registerInspectorWidget({ id: "r6-p15", lane: "1", owns: [], source: { kind: "script", html: () => "", get script() { return inspectorScreenScript(); } } });

registerInspectorWidget({
  id: "r6-p15-2", lane: "10",
  owns: ["quote_name", "activity", "verticals_json", "lander_hero_media_url", "kind", "theme_id", "frame_template_id"],
  source: { kind: "script", html: () => "", script: BOARD_AB_SCRIPT },
});

registerInspectorWidget({
  id: "r6-p15-3", lane: "10", owns: [],
  source: { kind: "script", html: () => "", script: VALUES_WIDGET_SCRIPT },
});
