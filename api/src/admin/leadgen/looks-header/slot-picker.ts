import type { InspectorContext } from "../inspector/types";

export const headerPartModule = {
  key: "header-part",
  region: "inspector",
  html: ({ quoteId }: InspectorContext) => `<label data-header-slot-picker data-quote="${quoteId ? Number(quoteId) : ""}">
    Header position
    <select class="form-input" disabled>
      <option value="left">Left</option>
      <option value="centre">Centre</option>
      <option value="right">Right</option>
    </select>
  </label>
  <span class="form-help" role="status"></span>`,
  css: `[data-header-slot-picker]{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border-top:1px solid var(--c-border)}
    [data-header-slot-picker] select{width:auto}`,
  script: `window.__LG_INSPECTOR__.module('header-part', { mount: function (root, studio) {
    var quote = root.querySelector('[data-header-slot-picker]').getAttribute('data-quote');
    var url = '/api/admin/leadgen/dyn/header-area/settings?quote=' + encodeURIComponent(quote);
    var picker = root.querySelector('select');
    var status = root.querySelector('[role="status"]');
    var header, busy = false;

    function position(section) {
      if (!quote || !section.public_id || section.display_mode !== 'header') return -1;
      // Only top-level parts own slots. A container's children move with it.
      return section.content.components.indexOf(studio.selected());
    }
    function matches(area, section) {
      return area.section === section.public_id && area.slots.length === section.content.components.length;
    }
    function request(options) {
      return fetch(url, options).then(function (response) {
        return response.json().then(function (body) {
          if (!response.ok) throw new Error(body.error || 'Could not update header positions.');
          return body;
        });
      });
    }
    function render() {
      var section = studio.state(), index = position(section);
      root.hidden = index < 0 || (!!header && !matches(header, section));
      picker.disabled = root.hidden || busy || !header;
      picker.value = !root.hidden && header ? header.slots[index] : '';
    }
    function refresh() {
      render();
      if (root.hidden || header || busy) return;
      busy = true;
      status.textContent = 'Loading header positions…';
      request({ method: 'GET' }).then(function (area) {
        header = area;
        status.textContent = '';
      }).catch(function () {
        status.textContent = 'Could not load header positions. Select the part again to retry.';
      }).finally(function () {
        busy = false;
        render();
      });
    }
    picker.addEventListener('change', function () {
      var section = studio.state(), index = position(section), value = picker.value;
      if (picker.disabled || index < 0 || !matches(header, section) || !value || value === header.slots[index]) return;
      busy = picker.disabled = true;
      status.textContent = 'Saving header position…';
      // PUT replaces the whole area. Keep neighbours edited since the picker opened.
      request({ method: 'GET' }).then(function (area) {
        header = area;
        if (!matches(area, section)) throw new Error('The header changed. Reload it and try again.');
        var slots = area.slots.slice();
        slots[index] = value;
        var next = { section: area.section, slots: slots };
        return request({ method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) })
          .then(function () { header = next; status.textContent = ''; });
      }).catch(function (error) {
        status.textContent = error.message || 'Could not save the header position.';
      }).finally(function () {
        busy = false;
        render();
      });
    });
    studio.on('select', refresh);
    studio.on('change', refresh);
    refresh();
  } })`,
} as const;
