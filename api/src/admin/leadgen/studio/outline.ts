import type { StudioModule } from "../inspector/types";
import { STUDIO_CHIP_LAYOUT } from "../studio-tokens";

export const module: StudioModule = {
  key: "outline",
  region: "left",
  html: () => `<section class="studio-outline" aria-label="Outline">
    <div data-outline-identity></div>
    <header><h3>Outline</h3><span class="studio-chip studio-chip-validation studio-chip-fit" data-outline-issue-chip role="status" title="Checking…">Checking…</span></header>
    <p data-outline-general hidden></p>
    <ul data-outline-parts></ul>
  </section>`,
  css: `#lg-section-editor .lg-editor-pubid{position:static;inset:auto;z-index:auto;display:block;width:fit-content;margin-bottom:${STUDIO_CHIP_LAYOUT.rowGap}px}
    .studio-chip-fit{box-sizing:border-box;min-width:0;max-width:100%;min-height:${STUDIO_CHIP_LAYOUT.minHeight}px;white-space:normal;overflow-wrap:anywhere}
    .studio-outline{padding-block-end:${STUDIO_CHIP_LAYOUT.safeInset}px}
    .studio-outline header{display:flex;align-items:center;justify-content:space-between;gap:${STUDIO_CHIP_LAYOUT.rowGap}px;flex-wrap:wrap}
    .studio-topbar>div:has(>[data-studio-validation-chip]){min-width:0;max-width:100%;flex-wrap:wrap}
    .studio-outline h3{margin:0}.studio-outline [data-outline-issue-chip]{cursor:default}
    .studio-outline ul{list-style:none;margin:4px 0;padding:0}.studio-outline li>ul{padding-inline-start:12px;border-inline-start:1px solid var(--c-border)}
    .studio-outline button{display:block;max-width:100%;text-align:start;font:inherit;color:inherit;background:none;border:0;padding:4px 0;cursor:pointer;overflow-wrap:anywhere}
    .studio-outline .studio-outline-name{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .studio-outline button:hover{text-decoration:underline}.studio-outline [data-outline-issue]{display:block}
    .studio-outline [data-outline-issue],.studio-outline [data-outline-general]{color:var(--c-danger,#8a1f11);font-size:12px;overflow-wrap:anywhere}`,
  script: String.raw`window.__LG_INSPECTOR__.module('outline', { mount: function (root, studio) {
    var chip = root.querySelector('[data-outline-issue-chip]');
    var topChip = document.querySelector('[data-studio-validation-chip]');
    if (topChip) topChip.classList.add('studio-chip-fit');
    var sectionChip = document.querySelector('.lg-editor-pubid');
    if (sectionChip) {
      sectionChip.classList.add('studio-chip-fit');
      sectionChip.setAttribute('title', sectionChip.textContent);
      root.querySelector('[data-outline-identity]').appendChild(sectionChip);
    }
    var general = root.querySelector('[data-outline-general]');
    var parts = root.querySelector('[data-outline-parts]');
    var meta = document.getElementById('lg-studio-meta');
    var types = meta ? JSON.parse(meta.textContent || '{}').types || {} : {};
    var rowsById, rowsByPath;
    var checked = [];
    var saveOnly = [];
    var pendingSave = null;
    var idleText, timer, revision = 0;

    function rowLabel(text, qid) {
      var el = document.createElement(qid ? 'button' : 'span');
      if (qid) el.type = 'button';
      el.className = 'studio-chip-fit';
      el.textContent = text;
      el.setAttribute('title', text);
      return el;
    }
    function drawParts(nodes, list, base) {
      if (!Array.isArray(nodes)) return;
      nodes.forEach(function (node, index) {
        if (!node) return;
        var path = base + '[' + index + ']';
        var item = document.createElement('li');
        var row = document.createElement('div');
        var props = node.props || {};
        var name = props.label || props.text || (types[node.type] || {}).label || 'Part';
        var label = rowLabel(name, node.question_id);
        label.classList.add('studio-outline-name');
        row.appendChild(label);
        rowsByPath[path] = row;
        if (node.question_id) {
          row.setAttribute('data-outline-qid', node.question_id);
          rowsById[node.question_id] = row;
        }
        item.appendChild(row);
        if (Array.isArray(node.children) && node.children.length) {
          var children = document.createElement('ul');
          drawParts(node.children, children, path + '.children');
          item.appendChild(children);
        }
        list.appendChild(item);
      });
    }
    function refreshParts(content) {
      rowsById = Object.create(null);
      rowsByPath = Object.create(null);
      parts.textContent = '';
      drawParts(content.components, parts, 'components');
    }
    parts.addEventListener('click', function (event) {
      var row = event.target.closest('[data-outline-qid]');
      if (row) studio.select(row.getAttribute('data-outline-qid'));
    });

    var duplicateButton = document.querySelector('[data-studio-act="duplicate"]');
    function editingField(target) {
      if (!target || !target.closest) return false;
      var editable = target.closest('[contenteditable]');
      return target.isContentEditable || target.closest('input, textarea, select') ||
        (editable && editable.getAttribute('contenteditable').toLowerCase() !== 'false');
    }
    function deleteKey(event) {
      return event.key === 'Delete' || event.key === 'Backspace';
    }
    function partShortcut(event, allowDelete) {
      if (event.defaultPrevented || event.isComposing) return;
      var remove = allowDelete && deleteKey(event);
      var duplicate = (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey &&
        (event.key === 'd' || event.key === 'D');
      if ((!remove && !duplicate) || editingField(event.target)) return;
      var selected = studio.selected();
      if (!selected || (duplicate && (!duplicateButton || duplicateButton.disabled))) return;
      event.preventDefault();
      if (remove) studio.remove(selected.question_id);
      else duplicateButton.click();
    }
    document.addEventListener('keydown', function (event) {
      var target = event.target;
      if (!target || event.defaultPrevented) return;
      if (target.closest && target.closest('#lg-studio-canvas, #lg-studio-canvas-frame')) return;
      if (target === document.body || target === document.documentElement || target === root ||
          (target.closest && target.closest('.studio-outline, [data-studio-canvas]'))) partShortcut(event, true);
    });

    // onCanvasKeyDown (ui-section-studio.ts:17332) owns canvas deletion. Let a
    // focused field keep native deletion even outside a Studio inline edit.
    function keepFieldKey(event) {
      if (deleteKey(event) && editingField(event.target)) event.stopPropagation();
    }
    function canvasShortcut(event) { partShortcut(event, false); }
    var surface = document.getElementById('lg-studio-canvas');
    if (surface) {
      surface.addEventListener('keydown', keepFieldKey, true);
      surface.addEventListener('keydown', canvasShortcut);
    }
    var frame = document.getElementById('lg-studio-canvas-frame');
    function bindFrameKeys() {
      var doc = frame.contentDocument;
      if (doc && doc.body) {
        doc.body.addEventListener('keydown', keepFieldKey);
        doc.addEventListener('keydown', canvasShortcut);
      }
    }
    if (frame) {
      frame.addEventListener('load', bindFrameKeys);
      bindFrameKeys();
    }

    // Same walk as componentByProblemPath in ui-section-studio.ts:20485.
    function partForField(content, field) {
      if (field.indexOf('content.components[') !== 0) return null;
      var steps = field.match(/components\[(\d+)\]|children\[(\d+)\]/g) || [];
      var list = content.components, node = null;
      for (var i = 0; i < steps.length; i++) {
        var index = Number(steps[i].replace(/[^0-9]/g, ''));
        if (!list || !list[index]) break;
        node = list[index];
        list = node.children;
      }
      return node ? { node: node, path: steps.slice(0, i).join('.') } : null;
    }
    function refusalIssues(body, content) {
      var fields = body.fields || {};
      var keys = Object.keys(fields);
      if (!keys.length) return [{ field: '', qid: null, message: body.error || 'Save failed' }];
      return keys.map(function (field) {
        var part = partForField(content, field);
        var node = part && part.node;
        var match = field.match(/\.(props\.other\.)?choices\[(\d+)\]/);
        var choiceName = '';
        if (node && match) {
          var choices = match[1] ? node.props && node.props.other && node.props.other.choices : node.choices;
          var choice = choices && choices[Number(match[2])];
          choiceName = (choice && choice.label) || 'Choice ' + (Number(match[2]) + 1);
        }
        return { field: field, path: part && part.path, qid: (node && node.question_id) || null, message: fields[field], choice: choiceName };
      });
    }
    function syncTopChip() {
      if (!topChip) return;
      topChip.textContent = chip.textContent;
      topChip.setAttribute('title', chip.textContent);
      topChip.setAttribute('data-issue-count', chip.getAttribute('data-issue-count'));
    }
    function renderIssues() {
      var issues = saveOnly.concat(checked.filter(function (issue) {
        return !saveOnly.some(function (saved) { return saved.field === issue.field; });
      }));
      studio.issues().forEach(function (local) {
        if (!issues.some(function (issue) { return issue.qid === local.qid && issue.message === local.message; })) issues.push(local);
      });
      Array.prototype.forEach.call(parts.querySelectorAll('[data-outline-issue]'), function (mark) {
        mark.parentNode.removeChild(mark);
      });
      var messages = [];
      issues.forEach(function (issue) {
        // The path distinguishes missing or duplicate IDs. The ID follows a moved part.
        var row = rowsByPath[issue.path];
        if (!row || row.getAttribute('data-outline-qid') !== issue.qid) row = issue.qid && rowsById[issue.qid];
        var text = issue.choice ? issue.choice + ' — ' + issue.message : issue.message;
        if (!row) { messages.push(text); return; }
        var mark = rowLabel(text, issue.qid);
        mark.setAttribute('data-outline-issue', '');
        row.appendChild(mark);
      });
      general.textContent = messages.join(' · ');
      general.hidden = !messages.length;
      chip.setAttribute('data-issue-count', String(issues.length));
      chip.textContent = issues.length ? issues.length + (issues.length === 1 ? ' issue' : ' issues') : idleText;
      chip.setAttribute('title', chip.textContent);
      syncTopChip();
    }

    function check(publicId, version) {
      // Keep the serialized deep copy for both the request and its field paths.
      // collectSection migrates the live model in place and belongs to Save.
      var contentJson = JSON.stringify(studio.state().content);
      fetch('/api/admin/leadgen/sections/' + encodeURIComponent(publicId) + '/check-save', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ content_json: contentJson })
      }).then(function (response) {
        return response.json().then(function (body) {
          if (revision !== version) return;
          if (response.status === 200 && body.ok === true) {
            checked = [];
            idleText = 'No issues';
          } else {
            checked = refusalIssues(body, JSON.parse(contentJson));
          }
          renderIssues();
        });
      }).catch(function () {
        if (revision !== version) return;
        idleText = 'Could not check this section';
        renderIssues();
      });
    }
    function scheduleCheck(publicId) {
      var version = ++revision;
      clearTimeout(timer);
      if (publicId) timer = setTimeout(function () { check(publicId, version); }, 400);
    }
    function change() {
      var state = studio.state();
      refreshParts(state.content);
      idleText = state.public_id ? 'Checking…' : 'Save to check';
      if (state.public_id) checked = [];
      scheduleCheck(state.public_id);
      renderIssues();
      // markDirty emits change before the Studio repaints its structural-only chip.
      // Preserve that button's Validation drawer action and finish its label before paint.
      if (topChip) Promise.resolve().then(syncTopChip);
    }
    studio.on('change', change);
    var saveButton = document.getElementById('lg-section-save');
    if (saveButton) saveButton.addEventListener('click', function () {
      // The Studio's earlier click handler has collected the submitted tree and disabled Save.
      // A response may arrive after the operator moves a part to another row.
      if (saveButton.disabled) pendingSave = { version: revision, content: JSON.parse(JSON.stringify(studio.state().content)) };
    });
    studio.on('save-refused', function (detail) {
      var state = studio.state();
      var submitted = pendingSave ? pendingSave.content : state.content;
      var editedSinceSave = pendingSave && pendingSave.version !== revision;
      pendingSave = null;
      scheduleCheck(editedSinceSave ? state.public_id : null);
      refreshParts(state.content);
      checked = [];
      saveOnly = [];
      refusalIssues(detail, submitted).forEach(function (issue) {
        // A content-only check cannot clear a refusal about an unsent form field.
        if (issue.field === 'content_json' || issue.field.indexOf('content.') === 0) checked.push(issue);
        else saveOnly.push(issue);
      });
      renderIssues();
    });
    studio.on('saved', function () {
      pendingSave = null;
      checked = [];
      saveOnly = [];
      change();
    });
    change();
  }});`,
};
