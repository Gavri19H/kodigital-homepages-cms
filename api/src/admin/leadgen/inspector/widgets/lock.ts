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
  function unlockMessage(body, maps, questionId) {
    var usage = body && body.usage;
    var count = body && body.live_funnels;
    if (!Number.isSafeInteger(count) || count < 0 || !usage ||
        !Array.isArray(usage.variants) || !Array.isArray(usage.rules) || !Array.isArray(maps)) {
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
    return ['Offer maps for this answer', list(matchingMaps, 'offer_payload_field_path'), '',
      'Routing rules that send visitors to this section', list(usage.rules, 'name'), '',
      'Used in ' + count + (count === 1 ? ' live funnel.' : ' live funnels.')].join('\\n');
  }

  function anchorUnlockDialog(dialog, field) {
    var captureScroll = { capture: true };
    function stop() {
      if (window.removeEventListener) {
        window.removeEventListener('resize', place);
        window.removeEventListener('scroll', place, captureScroll);
      }
    }
    function place() {
      if (dialog.isConnected === false) { stop(); return; }
      var anchor = field.getBoundingClientRect();
      var width = document.documentElement.clientWidth || window.innerWidth;
      var height = document.documentElement.clientHeight || window.innerHeight;
      var gap = 8;
      var below = height - anchor.bottom - 2 * gap;
      var above = anchor.top - 2 * gap;
      var room = Math.max(above, below);
      dialog.style.maxHeight = room > 0 ? 'min(80vh, ' + room + 'px)' : '';
      var panel = dialog.getBoundingClientRect();
      var top = panel.height > below && above > below ? anchor.top - gap - panel.height : anchor.bottom + gap;
      dialog.style.top = Math.max(gap, Math.min(top, height - panel.height - gap)) + 'px';
      dialog.style.left = Math.max(gap, Math.min(anchor.left, width - panel.width - gap)) + 'px';
    }
    place();
    if (window.addEventListener) {
      window.addEventListener('resize', place);
      window.addEventListener('scroll', place, captureScroll);
    }
    return stop;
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
      var lock = document.createElement('div');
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
      if (document.getElementById('lg-section-usage-warning')) {
        var noticeId = 'lg-insp-lock-notice-' + ctx.controlId;
        status.setAttribute('id', noticeId);
        status.textContent = 'Could not check where this section is used';
        button.disabled = true;
        button.setAttribute('aria-describedby', noticeId);
        return;
      }

      button.addEventListener('click', function () {
        var studio = api.studio;
        var sectionId = studio && studio.state().public_id;
        if (!sectionId) {
          status.textContent = 'This field is locked because the section has no saved usage to check.';
          return;
        }
        function stillSelected() {
          if (lock.parentNode !== field) return false;
          var selected = studio.selected();
          if (studio.state().public_id === sectionId && selected &&
              (selected === record || (record.question_id && selected.question_id === record.question_id))) return true;
          status.textContent = 'The selection changed. This field is still locked.';
          button.disabled = false;
          return false;
        }
        button.disabled = true;
        status.textContent = 'Checking section usage…';
        fetch('/api/admin/leadgen/sections/' + encodeURIComponent(sectionId) + '/usage', {
          credentials: 'same-origin', headers: { Accept: 'application/json' }
        }).then(function (response) {
          if (!response.ok) throw new Error('Section usage request failed');
          return response.json();
        }).then(function (body) {
          if (!stillSelected()) return;
          var message = unlockMessage(body, studio.state().answer_maps, record.question_id);
          var dialog = document.createElement('dialog');
          dialog.className = 'lg-media-picker-panel';
          dialog.style.position = 'fixed';
          dialog.style.inset = 'auto';
          dialog.style.margin = '0';
          dialog.style.boxSizing = 'border-box';
          dialog.style.width = 'min(360px, calc(100% - 16px))';
          dialog.setAttribute('aria-label', 'Unlock this field?');
          dialog.innerHTML = '<h2 class="form-label">Unlock this field?</h2>' +
            '<p style="white-space:pre-line;overflow-wrap:anywhere"></p>' +
            '<div class="studio-pair"><button type="button" class="btn btn-sm btn-outline" data-insp-lock-cancel>Cancel</button>' +
            '<button type="button" class="btn btn-sm btn-secondary" data-insp-lock-confirm>Unlock</button></div>';
          dialog.querySelector('p').textContent = message;
          var cancelButton = dialog.querySelector('[data-insp-lock-cancel]');
          function cancel() {
            if (dialog.parentNode !== lock) return;
            stopPositioning();
            lock.removeChild(dialog);
            status.textContent = 'Unlock cancelled. This field is still locked.';
            button.disabled = false;
            button.focus();
          }
          cancelButton.addEventListener('click', cancel);
          dialog.addEventListener('cancel', function (event) { event.preventDefault(); cancel(); });
          dialog.querySelector('[data-insp-lock-confirm]').addEventListener('click', function () {
            if (dialog.parentNode !== lock) return;
            stopPositioning();
            lock.removeChild(dialog);
            if (!stillSelected()) return;
            api.onInput('unlock:' + ctx.path);
            permission.unlocked = true;
            Array.prototype.forEach.call(controls, function (el) { el.removeAttribute('disabled'); });
            field.removeChild(lock);
            if (controls.length) controls[0].focus();
          });
          lock.appendChild(dialog);
          status.textContent = '';
          if (dialog.showModal) dialog.showModal();
          else dialog.setAttribute('open', '');
          var stopPositioning = anchorUnlockDialog(dialog, field);
          cancelButton.focus();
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
