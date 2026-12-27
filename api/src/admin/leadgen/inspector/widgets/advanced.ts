import { fixUrl } from "../../dynamic/check/fix-links";
import { registerInspectorWidget } from "../adapter";

export const WIDGET_ID = "advanced";
const owns = ["props", "layout", "conditional"];

// The section route returns CheckFindings. Build their possible Studio links
// with the publish check's fixUrl; the selected record supplies the IDs.
const linkModel = { quote: { id: 0, public_id: "", name: "" }, live: false, funnels: [], screens: [], areas: {} };
const linkFinding = { rule: "part-warnings", key: "", level: "warning", message: "", section: "__SECTION__" } as const;
const warningLinks = {
  section: fixUrl(linkFinding, linkModel),
  ...Object.fromEntries(([undefined, "content", "style", "animation", "action", "show when"] as const).map(tab =>
    [tab ?? "part", fixUrl({ ...linkFinding, qid: "__QID__", tab }, linkModel)])),
};

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "1",
  owns,
  source: {
    kind: "script",
    html: () => `<button type="button" class="btn btn-sm btn-outline" data-raw-view>View</button>
<button type="button" class="btn btn-sm btn-outline" data-raw-edit>Edit raw data…</button>
<pre data-raw-preview hidden></pre>
<textarea class="form-input" aria-label="Raw part data" data-raw-editor rows="12" readonly hidden></textarea>
<button type="button" class="btn btn-sm" data-raw-apply hidden>Apply</button>
<span class="form-help" role="status" data-raw-status></span>`,
    script: `
  var api = window.__LG_INSPECTOR__;
  var owns = ${JSON.stringify(owns)};
  function object(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }
  function ownValue(parent, key) {
    return parent != null && Object.prototype.hasOwnProperty.call(parent, key) ? parent[key] : undefined;
  }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

  function warningsView(ctx) { return ctx && ctx.config && ctx.config.view === 'part-warnings'; }
  var warningLinks = ${JSON.stringify(warningLinks)};
  function warningHref(row) {
    // fix-links.ts:5-7,18-19: a legacy question ID unsuitable for a deep link opens its section.
    var template = /^[A-Za-z0-9_-]+$/.test(row.qid) ? warningLinks[row.tab] || warningLinks.part : warningLinks.section;
    return template.replace(/__SECTION__|__QID__/g, function (key) {
      return encodeURIComponent(key === '__SECTION__' ? row.section : row.qid);
    });
  }
  // Catalogue 60-offers.js:37,138. Other part checks use the shared Fix link.
  var warningFixes = {
    email_before_checkout: ['No screen before this one asks for an email', 'Add an Email part on an earlier screen ›'],
    timer_waiting: ['Price list "Timer discount" is kept', 'Pick a timer ›'],
    nothing_after_payment: ['', 'Pick where the visitor goes after paying (Content › After › After payment go to) ›']
  };
  function populateWarnings(record, slot, ctx) {
    var state = api.studio && api.studio.state && api.studio.state();
    var section = ctx.sectionPublicId || (state && state.public_id);
    var qid = record && record.question_id;
    slot.textContent = '';
    var status = document.createElement('div');
    status.setAttribute('role', 'status');
    slot.appendChild(status);
    if (!section || !qid) { status.textContent = 'No warnings'; return; }
    status.textContent = 'Checking warnings…';
    return fetch('/api/admin/leadgen/dyn/check/section/' + encodeURIComponent(section), { credentials: 'same-origin' })
      .then(function (response) {
        if (!response.ok) throw new Error('Section check failed');
        return response.json();
      }).then(function (result) {
        if (status.parentNode !== slot) return; // A later selection owns the slot.
        var rows = result.findings.filter(function (row) { return row.qid === qid; });
        if (!rows.length) { status.textContent = 'No warnings'; return; }
        var list = document.createElement('ul');
        list.setAttribute('aria-label', 'Warnings on this part');
        rows.forEach(function (row) {
          var item = document.createElement('li');
          var message = document.createElement('strong');
          var unchecked = slot.closest('[data-builder-studio] [data-insp-entry=part-checkout]') &&
            /^(Price|Coupon) “(.*?)” (?:was not checked with Stripe|has not been checked yet) [(]offer (.*?)[)]/.exec(row.message);
          message.textContent = unchecked ? unchecked[1] + ' “' + unchecked[2] + '” not checked' : row.message;
          if (unchecked) message.title = unchecked[3].split(', plan ')[0];
          item.appendChild(message);
          var fix = document.createElement('div');
          fix.className = 'form-help';
          var words = warningFixes[row.rule] || ['', 'Fix ›'];
          if (words[0]) fix.textContent = words[0] + ' · ';
          var link = document.createElement('a');
          link.setAttribute('href', warningHref(row));
          link.textContent = words[1];
          fix.appendChild(link);
          item.appendChild(fix);
          list.appendChild(item);
        });
        status.textContent = '';
        status.appendChild(list);
      }).catch(function () { status.textContent = 'Warnings could not be loaded.'; });
  }

  function check(before, after, slot, live, node) {
    if (!object(after)) return 'Raw part data must be a JSON object.';
    if (!same(before.type, after.type)) return 'The part type cannot be changed here.';
    if (!same(before.question_id, after.question_id)) return 'The part ID cannot be changed here.';
    if (!same(before.children, after.children)) return 'The children of this part cannot be changed here.';
    if (!live) return '';
    var locked = Object.create(null);
    locked.question_key = 'the analytics label';
    locked.internal_field = 'the internal field';
    var unlocked = Object.create(null);
    var panel = slot.closest('[data-insp-entry]');
    if (panel) Array.prototype.forEach.call(panel.querySelectorAll('[data-insp-lock-path]'), function (field) {
      var permission = field.inspectorLock;
      if (!permission || permission.owner !== (node.question_id || node)) return;
      var path = field.getAttribute('data-insp-lock-path');
      var label = field.querySelector('.form-label');
      locked[path] = locked[path] || (label ? label.textContent : 'this field');
      if (permission.unlocked) unlocked[path] = true;
    });
    var paths = Object.keys(locked);
    for (var i = 0; i < paths.length; i++) {
      var path = paths[i];
      var keys = path.split('.');
      if (!unlocked[path] && !same(keys.reduce(ownValue, before), keys.reduce(ownValue, after))) {
        return 'Unlock ' + locked[path] + ' before changing it.';
      }
    }
    return '';
  }

  // Replay just the raw differences on the binder's scratch. A guided edit to
  // a sibling property can arrive after the operator opened the raw editor.
  function copyEdit(scratch, key, before, after) {
    if (same(before, after)) return;
    var current = ownValue(scratch, key);
    if (after === undefined) {
      delete scratch[key];
    } else if ((before === undefined || object(before)) && object(after) && object(current)) {
      Object.keys(before || {}).forEach(function (child) {
        if (ownValue(after, child) === undefined) delete current[child];
      });
      Object.keys(after).forEach(function (child) {
        copyEdit(current, child, ownValue(before, child), after[child]);
      });
    } else {
      Object.defineProperty(scratch, key, {
        value: JSON.parse(JSON.stringify(after)), enumerable: true, writable: true, configurable: true
      });
    }
  }

  api.widget('${WIDGET_ID}', {
    mount: function (slot, ctx) {
      if (warningsView(ctx)) {
        slot.textContent = '';
        if (api.studio && api.studio.on) api.studio.on('saved', function () {
          var panel = slot.closest('[data-insp-entry]');
          if (panel && !panel.hidden) populateWarnings(api.studio.selected(), slot, ctx);
        });
        return;
      }
      var preview = slot.querySelector('[data-raw-preview]');
      var editor = slot.querySelector('[data-raw-editor]');
      var apply = slot.querySelector('[data-raw-apply]');
      var status = slot.querySelector('[data-raw-status]');
      var node, opened, rawWasCollected;
      var edits = {};
      function closeEditor() {
        opened = null;
        editor.value = '';
        editor.setAttribute('readonly', '');
        editor.hidden = true;
        apply.hidden = true;
      }
      slot.inspectorCollectRaw = function (scratch) {
        rawWasCollected = true;
        Object.keys(edits).forEach(function (key) { copyEdit(scratch, key, edits[key].before, edits[key].after); });
      };
      function current() {
        var selected = api.studio && api.studio.selected();
        if (selected && selected !== node) {
          node = selected;
          edits = {};
        }
        if (api.collect) {
          rawWasCollected = false;
          var result = api.collect(node);
          // Reselecting even the same node starts a fresh binder. If it skipped
          // this slot, an older Apply has already been committed or discarded.
          if (!rawWasCollected) edits = {};
          return result.record;
        }
        var copy = JSON.parse(JSON.stringify(node));
        slot.inspectorCollectRaw(copy);
        return copy;
      }
      function view() {
        closeEditor();
        preview.textContent = JSON.stringify(current(), null, 2);
        preview.hidden = false;
        status.textContent = '';
      }
      slot.inspectorPopulateRaw = function (record) {
        if (node !== record) edits = {};
        node = record;
        closeEditor();
        preview.textContent = '';
        preview.hidden = true;
        status.textContent = '';
      };
      slot.querySelector('[data-raw-view]').addEventListener('click', view);
      slot.querySelector('[data-raw-edit]').addEventListener('click', function () {
        if (!window.confirm('Editing raw data warns first and checks it before saving.')) return;
        opened = current();
        editor.value = JSON.stringify(opened, null, 2);
        preview.hidden = true;
        editor.removeAttribute('readonly');
        editor.hidden = false;
        apply.hidden = false;
        status.textContent = '';
        editor.focus();
      });
      // The engine delegates input/change. A draft only touches the binder on Apply.
      function drafting(event) { event.stopPropagation(); }
      editor.addEventListener('input', drafting);
      editor.addEventListener('change', drafting);
      apply.addEventListener('click', function () {
        if (!opened) return;
        var parsed;
        try { parsed = JSON.parse(editor.value); }
        catch (error) { status.textContent = 'Enter valid JSON before applying.'; return; }
        var error = check(current(), parsed, slot, ctx.live, node);
        if (error) { status.textContent = error; return; }
        var changed = false;
        owns.forEach(function (key) {
          if (same(opened[key], parsed[key])) return;
          if (edits[key]) {
            copyEdit(edits[key], 'after', opened[key], parsed[key]);
            if (same(edits[key].before, edits[key].after)) delete edits[key];
          } else {
            edits[key] = { before: opened[key], after: parsed[key] };
          }
          changed = true;
        });
        if (changed) api.onInput(ctx.controlId);
        view();
      });
    },
    populate: function (record, slot, ctx) {
      if (warningsView(ctx)) return populateWarnings(record, slot, ctx);
      slot.inspectorPopulateRaw(record);
    },
    collect: function (scratch, slot, ctx) {
      if (!warningsView(ctx)) slot.inspectorCollectRaw(scratch);
    }
  });`,
  },
});
