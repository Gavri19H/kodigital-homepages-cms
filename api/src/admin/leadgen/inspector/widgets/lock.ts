import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "lock";

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "1",
  owns: [],
  source: {
    kind: "script",
    html: () => "",
    script: `
  function unlockMessage(usage, maps, questionId) {
    if (!usage || !Array.isArray(usage.variants) || !Array.isArray(usage.rules) || !Array.isArray(maps)) {
      throw new Error('Incomplete section usage');
    }
    function list(rows, key) {
      return rows.map(function (row) {
        var text = row[key];
        if (typeof text !== 'string' || !text.trim()) throw new Error('Incomplete section usage');
        return text;
      }).join('\\n') || 'None';
    }
    var matchingMaps = maps.filter(function (row) {
      return questionId && row.question_id === questionId;
    });
    // Studio loadUsage (ui-section-studio.ts:20229) counts distinct quotes across placements.
    var quotes = Object.create(null);
    usage.variants.forEach(function (row) {
      if (row.quote_public_id) quotes[row.quote_public_id] = true;
    });
    var count = Object.keys(quotes).length;
    return ['Offer maps for this answer', list(matchingMaps, 'offer_payload_field_path'), '',
      'Routing rules that send visitors to this section', list(usage.rules, 'name'), '',
      'Used in ' + count + (count === 1 ? ' quote.' : ' quotes.'), '', 'Unlock this field?'].join('\\n');
  }

  window.__LG_INSPECTOR__.widget('${WIDGET_ID}', {
    mount: function () {},
    populate: function (record, field, ctx) {
      var api = window.__LG_INSPECTOR__;
      var controls = field.querySelectorAll('[data-insp-input], [data-insp-option]');
      Array.prototype.forEach.call(controls, function (el) { el.setAttribute('disabled', ''); });
      field.setAttribute('data-insp-lock-path', ctx.path);
      var permission = { owner: record.question_id || record, unlocked: false };
      field.inspectorLock = permission;

      var previous = field.querySelector('[data-insp-lock]');
      if (previous) field.removeChild(previous);
      var lock = document.createElement('span');
      lock.setAttribute('data-insp-lock', '');
      var button = document.createElement('button');
      button.setAttribute('type', 'button');
      button.className = 'btn btn-sm btn-outline';
      button.textContent = 'Unlock…';
      var status = document.createElement('span');
      status.className = 'form-help';
      status.setAttribute('role', 'status');
      lock.appendChild(button);
      lock.appendChild(status);
      field.appendChild(lock);

      button.addEventListener('click', function () {
        var studio = api.studio;
        var sectionId = studio && studio.state().public_id;
        if (!sectionId) {
          status.textContent = 'This field is locked because the section has no saved usage to check.';
          return;
        }
        button.disabled = true;
        status.textContent = 'Checking section usage…';
        fetch('/api/admin/leadgen/sections/' + encodeURIComponent(sectionId) + '/usage', {
          credentials: 'same-origin', headers: { Accept: 'application/json' }
        }).then(function (response) {
          if (!response.ok) throw new Error('Section usage request failed');
          return response.json();
        }).then(function (body) {
          if (lock.parentNode !== field) return;
          var current = studio.state();
          var selected = studio.selected();
          if (current.public_id !== sectionId || !selected ||
              (selected !== record && (!record.question_id || selected.question_id !== record.question_id))) {
            status.textContent = 'The selection changed. This field is still locked.';
            button.disabled = false;
            return;
          }
          var message = unlockMessage(body.usage, current.answer_maps, record.question_id);
          if (!window.confirm(message)) {
            status.textContent = 'Unlock cancelled. This field is still locked.';
            button.disabled = false;
            return;
          }
          api.onInput('unlock:' + ctx.path);
          permission.unlocked = true;
          Array.prototype.forEach.call(controls, function (el) { el.removeAttribute('disabled'); });
          field.removeChild(lock);
          if (controls.length) controls[0].focus();
        }).catch(function () {
          status.textContent = 'Usage could not be loaded. This field is still locked. Try again.';
          button.disabled = false;
        });
      });
    },
    collect: function () {}
  });`,
  },
});
