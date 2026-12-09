import { SPAN_TOKEN_RE } from "../../../../public/leadgen/dynamic/shared/variables";
import type { DynFrameProgressStyle } from "../slots";
import { VAR_PICKER_SCRIPT } from "../var-picker";
import { visualFormatScript, visualPicker } from "./inspector-formats";

const segmentControls = `
  <div data-l6-segments></div>
  <template data-l6-segment-template>
    <fieldset class="form-group" data-l6-segment>
      <legend class="form-label"></legend>
      <label class="form-label">Label <input class="form-input" type="text" maxlength="40" required data-l6-label></label>
      ${visualPicker("lg-l6-segment-label")}
      <span class="form-help" role="status" data-l6-label-status></span>
      <div role="group" aria-label="Screens in this segment" data-l6-screens></div>
      <button type="button" class="btn btn-secondary btn-sm" data-l6-remove>Remove segment</button>
    </fieldset>
  </template>
  <button type="button" class="btn btn-secondary btn-sm" data-l6-add>Add segment</button>`;

function controls(label: string, sections: boolean): string {
  return `<fieldset aria-label="${label} settings" data-l6-fields disabled style="border:0;padding:0;min-width:0">
    ${sections ? segmentControls : ""}
    <fieldset class="form-group">
      <legend class="form-label">Hide on these screens</legend>
      <div data-l6-hide-on></div>
    </fieldset>
    ${sections ? `<label class="form-label"><input type="checkbox" data-l6-hide-unmapped> Hide on screens that are in no section</label>
    <label class="form-label"><input type="checkbox" data-l6-count-current> Count the current screen as done</label>` : ""}
  </fieldset>
  <button type="button" class="btn btn-primary btn-sm" data-l6-save disabled>Save</button>
  <p class="form-help" data-l6-status role="status"></p>`;
}

// Templates emits both slots' scripts in registration order. Their installer lives
// on the enclosing progress panel so both styles share one quote and write queue.
const editorScript = String.raw`
(function () {
  var block = document.querySelector('[data-dyn-progress-controls="dyn_sections"]');
  var match = /^\/admin\/leadgen\/quotes\/([^/]+)\/edit\/?$/.exec(window.location.pathname);
  if (!block || !match) return;
  var quoteId = decodeURIComponent(match[1]);
  var url = '/api/admin/leadgen/dyn/l6/progress?quote=' + encodeURIComponent(quoteId);
  var pending = Promise.resolve();
  ${visualFormatScript}

  function request(options) {
    var fallback = options ? 'Could not save progress settings. Try again.' : 'Could not load progress settings. Try again.';
    return fetch(url, options).then(function (response) {
      return response.json().catch(function () { return null; }).then(function (body) {
        if (response.ok && body) {
          if (!options) body.etag = response.headers.get('ETag');
          return body;
        }
        var issues = body && body.issues;
        var messages = Array.isArray(issues) ? issues.map(function (issue) { return issue.message; }).join(' ') : '';
        var error = new Error(messages || (body && body.error) || (response.status === 404 ? 'Funnel not found.' : fallback));
        error.status = response.status;
        throw error;
      });
    }, function () { throw new Error(fallback); });
  }

  function nodes(parent, selector) {
    return Array.prototype.slice.call(parent.querySelectorAll(selector));
  }

  function showScreens(list, screens, picked) {
    list.textContent = screens.length ? '' : 'No screens in this funnel.';
    screens.forEach(function (screen) {
      var label = document.createElement('label');
      label.className = 'form-label';
      var box = document.createElement('input');
      box.setAttribute('type', 'checkbox');
      box.value = screen.section_public_id;
      box.checked = picked.indexOf(box.value) !== -1;
      label.appendChild(box);
      label.appendChild(document.createTextNode(' ' + screen.name));
      list.appendChild(label);
    });
  }

  function pickedScreens(list) {
    return nodes(list, 'input').filter(function (box) { return box.checked; })
      .map(function (box) { return box.value; });
  }

  function segmentEditor(block, changed) {
    var list = block.querySelector('[data-l6-segments]');
    var template = block.querySelector('[data-l6-segment-template]').content;
    var add = block.querySelector('[data-l6-add]');
    var hideUnmapped = block.querySelector('[data-l6-hide-unmapped]');
    var countCurrent = block.querySelector('[data-l6-count-current]');
    var screens = [];
    var nextLabel = 0;

    function numberRows() {
      var rows = nodes(list, '[data-l6-segment]');
      rows.forEach(function (row, index) {
        row.querySelector('legend').textContent = 'Segment ' + (index + 1);
        var remove = row.querySelector('[data-l6-remove]');
        remove.setAttribute('aria-label', 'Remove segment ' + (index + 1));
        remove.disabled = rows.length <= 1;
      });
      add.disabled = rows.length >= 8;
    }

    function appendRow(segment) {
      var row = template.querySelector('[data-l6-segment]').cloneNode(true);
      var field = row.querySelector('[data-l6-label]');
      var button = row.querySelector('[data-dyn-var-target]');
      var id = 'lg-l6-segment-label-' + (++nextLabel);
      field.setAttribute('id', id);
      field.value = segment.label;
      field.setAttribute('data-dyn-spans', JSON.stringify(segment.spans || {}));
      button.setAttribute('data-dyn-var-target', id);
      button.setAttribute('data-quote-id', quoteId);
      row.querySelector('#lg-l6-segment-label-formats').setAttribute('id', id + '-formats');
      var beforePick;
      button.addEventListener('click', function () {
        beforePick = { text: field.value, spans: field.getAttribute('data-dyn-spans'),
          start: field.selectionStart, end: field.selectionEnd };
      });
      field.addEventListener('input', function () {
        var status = row.querySelector('[data-l6-label-status]');
        if (beforePick && field.value.length > Number(field.getAttribute('maxlength'))) {
          field.value = beforePick.text;
          field.setAttribute('data-dyn-spans', beforePick.spans);
          field.selectionStart = beforePick.start;
          field.selectionEnd = beforePick.end;
          status.textContent = 'Shorten the label so the variable fits within 40 characters.';
        } else status.textContent = '';
        beforePick = null;
      });
      showScreens(row.querySelector('[data-l6-screens]'), screens, segment.screens);
      list.appendChild(row);
      l6Formats.bind(field, quoteId);
      return row;
    }

    add.addEventListener('click', function () {
      if (list.children.length >= 8) return;
      var row = appendRow({ label: '', screens: [] });
      numberRows();
      row.querySelector('[data-l6-label]').focus();
      changed();
    });
    list.addEventListener('click', function (event) {
      if (!event.target.hasAttribute('data-l6-remove') || list.children.length <= 1) return;
      list.removeChild(event.target.closest('[data-l6-segment]'));
      numberRows();
      add.focus();
      changed();
    });
    list.addEventListener('change', function (event) {
      var box = event.target;
      if (!box.checked || box.getAttribute('type') !== 'checkbox') return;
      nodes(list, 'input[type="checkbox"]').forEach(function (other) {
        if (other !== box && other.value === box.value) other.checked = false;
      });
    });

    return {
      show: function (value, available) {
        screens = available;
        list.textContent = '';
        value.segments.forEach(appendRow);
        numberRows();
        hideUnmapped.checked = value.hide_unmapped;
        countCurrent.checked = value.count_current === true;
      },
      read: function () {
        return {
          segments: nodes(list, '[data-l6-segment]').map(function (row) {
            var field = row.querySelector('[data-l6-label]');
            var segment = { label: field.value, screens: pickedScreens(row.querySelector('[data-l6-screens]')) };
            var spans = JSON.parse(field.getAttribute('data-dyn-spans') || '{}');
            var used = Object.create(null);
            field.value.replace(${SPAN_TOKEN_RE}, function (token, key) {
              if (Object.prototype.hasOwnProperty.call(spans, key)) used[key] = spans[key];
              return token;
            });
            if (Object.keys(used).length) segment.spans = used;
            return segment;
          }),
          hide_unmapped: hideUnmapped.checked,
          count_current: countCurrent.checked
        };
      }
    };
  }

  function defaults(key, screens) {
    if (key === 'counter') return { hide_on: [] };
    return {
      segments: [{ label: 'Progress', screens: screens.map(function (screen) { return screen.section_public_id; }) }],
      hide_on: [], hide_unmapped: false, count_current: false
    };
  }

  // Screens can be removed or turned into pop-ups while settings exist. Only
  // send picks still offered by this quote, including in the inactive style.
  function keepAvailableScreens(settings, screens) {
    var available = Object.create(null);
    screens.forEach(function (screen) { available[screen.section_public_id] = true; });
    function keep(id) { return available[id] === true; }
    if (settings.sections) {
      settings.sections.hide_on = settings.sections.hide_on.filter(keep);
      settings.sections.segments.forEach(function (segment) { segment.screens = segment.screens.filter(keep); });
    }
    if (settings.counter) settings.counter.hide_on = settings.counter.hide_on.filter(keep);
  }

  // Server projection and form reads use different property order. Compare
  // the settings themselves when deciding whether an operator has edited them.
  function signature(value) {
    return value ? JSON.stringify([value.segments, value.hide_on, value.hide_unmapped, value.count_current === true]) : '';
  }

  function bind(block, key) {
    var fields = block.querySelector('[data-l6-fields]');
    var hideOn = block.querySelector('[data-l6-hide-on]');
    var save = block.querySelector('[data-l6-save]');
    var status = block.querySelector('[data-l6-status]');
    var ready = false;
    var busy = false;
    var dirty = false;
    var savedVersion;
    var cleanDraft;
    var parts = key === 'sections' ? segmentEditor(block, changed) : null;

    function read() {
      var value = parts ? parts.read() : {};
      value.hide_on = pickedScreens(hideOn);
      return value;
    }
    function changed(event) {
      if (event) event.stopPropagation(); // The quote editor has a separate save.
      if (!ready || busy) return;
      dirty = signature(read()) !== cleanDraft;
      status.textContent = dirty ? 'Unsaved changes' : loadedStatus();
    }
    fields.addEventListener('input', changed);
    fields.addEventListener('change', changed);
    window.addEventListener('beforeunload', function (event) {
      if (dirty) { event.preventDefault(); event.returnValue = ''; }
    });

    function show(saved, screens) {
      var value = saved || defaults(key, screens);
      showScreens(hideOn, screens, value.hide_on);
      if (parts) parts.show(value, screens);
      savedVersion = signature(saved);
      cleanDraft = signature(read());
      dirty = false;
      ready = true;
    }

    function loadedStatus() {
      return savedVersion ? 'Saved settings loaded.' : 'Defaults shown. Click Save to use them.';
    }

    function run(message, operation) {
      busy = true;
      fields.disabled = true;
      save.disabled = true;
      status.textContent = message;
      pending = pending.then(operation).catch(function (error) {
        status.textContent = error.message;
      }).then(function () {
        busy = false;
        fields.disabled = !ready;
        save.disabled = false;
        save.textContent = ready ? 'Save' : 'Retry loading';
      });
    }

    function apply(data, retries) {
      var settings = data.settings || {};
      var current = settings[key];
      var value = read();
      if (signature(current) !== savedVersion) {
        // Another editor can create this style while its untouched defaults are on screen.
        var untouchedDefaults = !savedVersion && signature(value) === cleanDraft;
        if (!untouchedDefaults && signature(value) !== signature(current)) {
          throw new Error('Another editor changed this progress style. Reload the page to review its saved settings before applying your changes.');
        }
        show(current, data.screens);
        status.textContent = loadedStatus();
        return;
      }
      if (!data.etag) throw new Error('Could not confirm the latest progress settings. Try again.');
      settings[key] = value;
      keepAvailableScreens(settings, data.screens);
      status.textContent = 'Saving...';
      var headers = { 'Content-Type': 'application/json', 'If-Match': data.etag };
      return request({ method: 'PUT', headers: headers, body: JSON.stringify(settings) })
        .then(function (saved) {
          show(saved[key], data.screens);
          status.textContent = 'Saved';
        }, function (error) {
          if (error.status !== 412 || retries === 0) throw error;
          return request().then(function (fresh) { return apply(fresh, retries - 1); });
        });
    }

    function load() {
      if (busy || dirty) return;
      ready = false;
      run('Loading screens...', function () {
        return request().then(function (data) {
          show(data.settings && data.settings[key], data.screens);
          status.textContent = loadedStatus();
        });
      });
    }
    save.addEventListener('click', function () {
      if (busy) return;
      if (!ready) { load(); return; }
      // Each PUT replaces both styles. Read the current sibling inside the queue.
      run('Saving...', function () { return request().then(function (data) { return apply(data, 2); }); });
    });
    var wasHidden = true;
    function syncVisibility() {
      var becameVisible = wasHidden && !block.hidden;
      wasHidden = block.hidden;
      if (becameVisible) load();
    }
    new MutationObserver(syncVisibility).observe(block, { attributes: true, attributeFilter: ['hidden'] });
    syncVisibility();
  }
  block.parentNode.l6BindProgress = bind;
}());`;

function bindStyle(key: "sections" | "counter"): string {
  return `(function () {
  var block = document.querySelector('[data-dyn-progress-controls="dyn_${key}"]');
  if (block && block.parentNode.l6BindProgress) block.parentNode.l6BindProgress(block, '${key}');
}());`;
}

export const progressStyles: DynFrameProgressStyle[] = [
  { lane: "l6", key: "dyn_sections", label: "Sections with labels", controlsHtml: controls("Sections with labels", true),
    script: VAR_PICKER_SCRIPT.replace(/[^\x00-\x7f]/g, ch => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"))
      + "\n" + editorScript + "\n" + bindStyle("sections") },
  { lane: "l6", key: "dyn_counter", label: "Counter + bar", controlsHtml: controls("Counter + bar", false),
    script: bindStyle("counter") },
];
