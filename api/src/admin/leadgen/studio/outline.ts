import { groups as afterAnswerGroups } from "../../../public/leadgen/dynamic/l2/after-answer";
import { L2_KEYS } from "../../../public/leadgen/dynamic/l2/shared/types";
import { jsonForScriptTag } from "../dynamic/l11/connectors-ui";
import { CATALOGUE } from "../inspector/catalogue.generated";
import { TYPE_MAPS } from "../inspector/spec";
import type { StudioModule } from "../inspector/types";
import { STUDIO_CHIP_LAYOUT, STUDIO_COLOR } from "../studio-tokens";

// Project the inspector's type map into the labels needed by the rail. Like
// entryForNode, try equality before presence, then the longest matching path,
// then Type:kind and the plain type. A null name denotes a read-only entry.
function outlineNames() {
  const entries = new Map(CATALOGUE.map(entry => [entry.id, entry]));
  const typeMap: Record<string, string> = Object.assign(Object.create(null), ...TYPE_MAPS);
  const names: Record<string, string | null> = Object.create(null);
  type Predicate = { path: string; equals?: string; name: string | null };
  const predicates: Record<string, Predicate[]> = Object.create(null);
  for (const [key, id] of Object.entries(typeMap)) {
    const entry = entries.get(id);
    const name = entry && !entry.readOnly ? entry.name : null;
    const [type, condition] = key.split("?");
    if (condition && type) {
      const at = condition.indexOf("=");
      const rule = at < 0 ? { path: condition, name } : { path: condition.slice(0, at), equals: condition.slice(at + 1), name };
      (predicates[type] ??= []).push(rule);
    } else {
      names[key] = name;
    }
  }
  for (const rules of Object.values(predicates)) {
    rules.sort((a, b) => Number(b.equals !== undefined) - Number(a.equals !== undefined) || b.path.length - a.path.length);
  }
  const afterAnswerTypes = afterAnswerGroups.find(group => group.key === L2_KEYS.afterAnswer)!.forTypes;
  return jsonForScriptTag({ names, predicates, older: entries.get("part-older")!.name, afterAnswerTypes });
}

export const module: StudioModule = {
  key: "outline",
  region: "left",
  html: ctx => `<section class="studio-outline" aria-label="Outline"${ctx.quoteId ? ` data-outline-quote="${Number(ctx.quoteId)}"` : ""}>
    <div data-outline-identity></div>
    <header><h3>Outline</h3><span class="studio-chip studio-chip-validation studio-chip-fit" data-outline-issue-chip role="status" title="Checking…">Checking…</span></header>
    <p data-outline-general hidden></p>
    <div class="studio-outline-tools" role="group" aria-label="Part">
      <button type="button" data-outline-act="undo" aria-label="Undo">↶ Undo</button>
      <button type="button" data-outline-act="redo" aria-label="Redo">↷ Redo</button>
      <button type="button" data-outline-act="duplicate">Duplicate</button>
      <details data-outline-group><summary>Group</summary><fieldset><legend>Group as</legend>
        <button type="button" data-outline-wrap="Stack">Stack</button>
        <button type="button" data-outline-wrap="CardPanel">Card</button>
        <button type="button" data-outline-wrap="GridContainer">Grid</button>
        <button type="button" data-outline-wrap="Columns">Columns</button>
      </fieldset></details>
      <button type="button" data-outline-act="ungroup">Ungroup</button>
      <select data-outline-move-into aria-label="Move into a group"><option value="">Move into a group</option></select>
      <button type="button" data-outline-act="move-out">Move out of the group</button>
      <button type="button" data-outline-act="delete">Delete</button>
    </div>
    <p data-outline-load-error role="status" hidden>Could not load the funnel outline.</p>
    <ul data-outline-parts aria-label="Screens and sections"></ul>
    <script type="application/json" data-outline-names>${outlineNames()}</script>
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
    .studio-outline [data-outline-screen]>span,.studio-outline [data-outline-current-section]{font-weight:600}
    .studio-outline [data-outline-screen]>small{display:block;color:${STUDIO_COLOR.mutedLabel}}
    .studio-outline [data-outline-qid],.studio-outline [data-outline-view]{padding-inline:6px;border-radius:6px}
    .studio-outline [data-outline-kept]{color:${STUDIO_COLOR.mutedLabel}}
    .studio-outline [data-outline-kept] .studio-outline-name::after{content:" · Kept";font-size:11px}
    .studio-outline [data-outline-selected]{background:${STUDIO_COLOR.navy};color:${STUDIO_COLOR.white}}
    .studio-outline [data-outline-selected][data-outline-kept]{background:${STUDIO_COLOR.muted};color:${STUDIO_COLOR.white}}
    .studio-outline-tools,.studio-outline-tools fieldset{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
    .studio-outline-tools{margin-block:6px;padding-bottom:6px;border-bottom:1px solid ${STUDIO_COLOR.linePanel}}
    .studio-outline-tools button,.studio-outline-tools summary,.studio-outline-tools select{max-width:100%;border:1px solid ${STUDIO_COLOR.lineControl};border-radius:6px;background:${STUDIO_COLOR.white};padding:3px 6px;font:inherit;font-size:12px;cursor:pointer}
    .studio-outline-tools fieldset{margin:4px 0;padding:4px;border:0}.studio-outline-tools button:disabled,.studio-outline-tools select:disabled{color:${STUDIO_COLOR.mutedLabel};cursor:default}
    .studio-outline button:hover{text-decoration:underline}.studio-outline [data-outline-issue]{display:block}
    .studio-outline [data-outline-issue],.studio-outline [data-outline-general]{color:var(--c-danger,#8a1f11);font-size:12px;overflow-wrap:anywhere}`,
  script: String.raw`window.__LG_INSPECTOR__.module('outline', { mount: function (root, studio) {
    var inspector = window.__LG_INSPECTOR__;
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
    var studioMeta = meta ? JSON.parse(meta.textContent || '{}') : {};
    var types = studioMeta.types || {};
    var catalogue = JSON.parse(root.querySelector('[data-outline-names]').textContent);
    var tools = root.querySelector('.studio-outline-tools');
    var groupMenu = tools.querySelector('[data-outline-group]');
    var moveInto = tools.querySelector('[data-outline-move-into]');
    var sectionName = document.getElementById('lg-section-name');
    var editor = document.getElementById('lg-section-editor');
    var quoteId = window.location && window.location.search && new URLSearchParams(window.location.search).get('quote_id');
    quoteId = quoteId || (editor && editor.getAttribute('data-lg-quote-id')) || parts.closest('.studio-outline').getAttribute('data-outline-quote');
    var structure = null;
    var rowsById, rowsByPath;
    var checked = [];
    var saveOnly = [];
    var pendingSave = null;
    var idleText, timer, revision = 0;

    function own(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
    function entryName(node) {
      var rules = own(catalogue.predicates, node.type) ? catalogue.predicates[node.type] : [];
      for (var i = 0; i < rules.length; i++) {
        var rule = rules[i];
        var value = rule.path.split('.').reduce(function (parent, key) {
          return parent && typeof parent === 'object' && own(parent, key) ? parent[key] : undefined;
        }, node);
        if (value !== undefined && (own(rule, 'equals') ? String(value) === rule.equals : value !== null && value !== false)) return rule.name;
      }
      var kind = node.props && node.props.kind;
      var variant = node.type + ':' + kind;
      if (typeof kind === 'string' && own(catalogue.names, variant)) return catalogue.names[variant];
      return own(catalogue.names, node.type) ? catalogue.names[node.type] : null;
    }
    function partName(node, entry) {
      var props = node.props || {};
      if (typeof props.label === 'string' && props.label.trim()) return props.label;
      if (typeof props.text === 'string' && props.text.trim()) return props.text;
      return entry || (types[node.type] || {}).label || catalogue.older;
    }
    function rowLabel(text, interactive) {
      var el = document.createElement(interactive ? 'button' : 'span');
      if (interactive) el.type = 'button';
      el.className = 'studio-chip-fit';
      el.textContent = text;
      el.setAttribute('title', text);
      return el;
    }
    function viewRow(text, entryId, questionId) {
      var item = document.createElement('li');
      var button = rowLabel(text, true);
      button.classList.add('studio-outline-name');
      button.setAttribute('data-outline-view', entryId);
      if (questionId) button.setAttribute('data-outline-for', questionId);
      item.appendChild(button);
      return item;
    }
    function drawParts(nodes, list, base) {
      if (!Array.isArray(nodes)) return;
      nodes.forEach(function (node, index) {
        if (!node) return;
        var path = base + '[' + index + ']';
        var item = document.createElement('li');
        var row = document.createElement('div');
        var entry = entryName(node);
        var label = rowLabel(partName(node, entry), node.question_id);
        label.classList.add('studio-outline-name');
        if (!entry) {
          row.setAttribute('data-outline-kept', '');
          label.setAttribute('aria-label', label.textContent + ' (kept, read-only)');
        }
        row.appendChild(label);
        (rowsByPath[path] || (rowsByPath[path] = [])).push(row);
        if (node.question_id) {
          row.setAttribute('data-outline-qid', node.question_id);
          (rowsById[node.question_id] || (rowsById[node.question_id] = [])).push(row);
        }
        item.appendChild(row);
        var hasToast = catalogue.afterAnswerTypes.indexOf(node.type) !== -1;
        if (hasToast || (Array.isArray(node.children) && node.children.length)) {
          var children = document.createElement('ul');
          if (hasToast) children.appendChild(viewRow('Answer toast', 'part-answer-toast', node.question_id));
          drawParts(node.children, children, path + '.children');
          item.appendChild(children);
        }
        list.appendChild(item);
      });
    }
    function refreshParts(state) {
      rowsById = Object.create(null);
      rowsByPath = Object.create(null);
      parts.textContent = '';
      var foundCurrent = false;
      var currentName = (sectionName && sectionName.value) || state.section_name;
      function section(list, id, name, current) {
        var item = document.createElement('li');
        item.setAttribute('data-outline-section', id || '');
        list.appendChild(item);
        if (current) {
          foundCurrent = true;
          var heading = rowLabel(currentName || name || 'Current section', true);
          heading.setAttribute('data-outline-current-section', '');
          heading.setAttribute('aria-current', 'page');
          item.appendChild(heading);
          var children = document.createElement('ul');
          item.appendChild(children);
          if (state.display_mode === 'popup') children.appendChild(viewRow('Pop-up', 'part-popup'));
          drawParts(state.content.components, children, 'components');
        } else {
          var link = document.createElement('a');
          link.textContent = name || 'Section';
          link.setAttribute('href', '/admin/leadgen/sections/' + encodeURIComponent(id) + '/edit?quote_id=' + encodeURIComponent(quoteId) + '&inspector=2');
          item.appendChild(link);
        }
      }
      // quoteStructureHandler (quotes-handlers.ts:6733-6743) supplies the
      // primary variant's composed pages. Each slot includes every candidate.
      function screen(page, funnel, index) {
        var item = document.createElement('li');
        var sections = document.createElement('ul');
        item.setAttribute('data-outline-screen', page.page_id);
        var name = page.name || (funnel ? 'Screen ' + (index + 1) : 'Shared first page');
        item.appendChild(rowLabel(name));
        if (funnel) item.setAttribute('data-outline-funnel', funnel.public_id);
        var context = funnel ? (structure.funnels.length > 1 && funnel.funnel_name) : (page.name && 'Shared first page');
        if (context && context !== name) {
          var caption = document.createElement('small');
          caption.textContent = context;
          item.appendChild(caption);
        }
        item.appendChild(sections);
        parts.appendChild(item);
        page.slots.forEach(function (slot) {
          slot.candidates.forEach(function (candidate) {
            section(sections, candidate.section_id, candidate.section_name, candidate.section_id === state.public_id);
          });
        });
      }
      if (structure) {
        if (structure.shared_page) screen(structure.shared_page, null, 0);
        structure.funnels.forEach(function (funnel) {
          funnel.active_variant_pages.forEach(function (page, index) { screen(page, funnel, index); });
        });
      }
      // A library section can be open in a quote before it has a placement.
      if (!foundCurrent) section(parts, state.public_id, state.public_id ? 'Current section' : 'New section', true);
      syncSelection();
    }
    parts.addEventListener('click', function (event) {
      var view = event.target.closest('[data-outline-view]');
      if (view) {
        var entryId = view.getAttribute('data-outline-view');
        if (entryId === 'part-answer-toast') {
          // Back restores the panel that was open when openView was called.
          studio.select(view.getAttribute('data-outline-for'));
          var question = studio.selected();
          if (question) inspector.openView(entryId, question, {});
        } else if (entryId === 'part-popup') {
          // The Studio island registers sectionProvider for the section owner.
          var record = sectionProvider.read();
          if (record && record.display_mode === 'popup') inspector.openView(entryId, record, { owner: 'section' });
        }
        return;
      }
      var row = event.target.closest('[data-outline-qid]');
      if (row) studio.select(row.getAttribute('data-outline-qid'));
      else if (event.target.closest('[data-outline-current-section]')) studio.select(null);
    });

    var maxDepth = studioMeta.max_depth || 4;
    // References belong to one action/paint. historyUndo/Redo replaces the
    // content object, so always start with the current Studio model.
    function arrangement(selected) {
      if (!selected || !entryName(selected)) return null;
      var picked, groups = [];
      function visit(list, parent) {
        var height = 0;
        list.forEach(function (node, index) {
          if (!node) return;
          var type = types[node.type] || {};
          var ref = { node: node, type: type, list: list, index: index, parent: parent, depth: parent ? parent.depth + 1 : 1, height: 0 };
          if (!picked && node.question_id === selected.question_id) picked = ref;
          if (type.container || type.question_group) {
            groups.push(ref);
            ref.height = 1 + visit(node.children || [], ref);
            height = Math.max(height, ref.height);
          }
        });
        return height;
      }
      visit(studio.state().content.components, null);
      if (!picked) return null;
      // subtreeMaxContainerDepth / moveIntoTargets (ui-section-studio.ts:6697,7198):
      // question groups hold only questions; no move into self, a child or the current parent.
      function fitsAt(depth) { return !picked.height || depth + picked.height - 1 <= maxDepth; }
      function accepts(group) {
        return (!group || !group.type.question_group || picked.type.question) && fitsAt(group ? group.depth + 1 : 1);
      }
      var targets = groups.filter(function (group) {
        if (group === picked.parent || !entryName(group.node) || !accepts(group)) return false;
        for (var up = group; up; up = up.parent) if (up === picked) return false;
        return true;
      });
      return { ref: picked, targets: targets, wrap: picked.depth <= maxDepth && fitsAt(picked.depth + 1),
        ungroup: picked.type.container && picked.node.children && picked.node.children.length,
        moveOut: picked.parent && accepts(picked.parent.parent) };
    }
    function actionButton(action) { return tools.querySelector('[data-outline-act="' + action + '"]'); }
    function syncHistory() {
      ['undo', 'redo'].forEach(function (action) {
        var original = document.querySelector('[data-studio-act="' + action + '"]');
        actionButton(action).disabled = !studio[action] || !!(original && original.disabled);
      });
    }
    // A Save may clear history after other pending owner saves finish.
    if (typeof MutationObserver !== 'undefined') {
      var historyObserver = new MutationObserver(syncHistory);
      ['undo', 'redo'].forEach(function (action) {
        var original = document.querySelector('[data-studio-act="' + action + '"]');
        if (original) historyObserver.observe(original, { attributes: true, attributeFilter: ['disabled'] });
      });
    }
    function syncSelection(detail) {
      var selected = studio.selected && studio.selected();
      var qid = detail ? detail.qid : (selected && selected.question_id);
      Object.keys(rowsById).forEach(function (id) {
        rowsById[id].forEach(function (row) {
          if (id === qid) row.setAttribute('data-outline-selected', '');
          else row.removeAttribute('data-outline-selected');
          row.querySelector('.studio-outline-name').setAttribute('aria-pressed', String(id === qid));
        });
      });
      var selection = arrangement(selected);
      actionButton('duplicate').disabled = !selection || selected.bind !== undefined;
      actionButton('delete').disabled = !selection;
      actionButton('ungroup').disabled = !selection || !selection.ungroup;
      actionButton('move-out').disabled = !selection || !selection.moveOut;
      groupMenu.hidden = !selection || !selection.wrap;
      if (groupMenu.hidden) groupMenu.open = false;
      var targets = selection ? selection.targets : [];
      moveInto.disabled = !targets.length;
      moveInto.textContent = '';
      var prompt = document.createElement('option');
      prompt.value = '';
      prompt.textContent = 'Move into a group';
      moveInto.appendChild(prompt);
      var counts = Object.create(null);
      targets.forEach(function (group) {
        var name = partName(group.node, entryName(group.node));
        counts[name] = (counts[name] || 0) + 1;
        var option = document.createElement('option');
        option.value = group.node.question_id;
        option.textContent = name + ' ' + counts[name];
        moveInto.appendChild(option);
      });
      moveInto.value = '';
      syncHistory();
    }
    // Grouping and moving across sibling lists drop layout.row and dissolve
    // a one-member remainder, as in clearNodeRow / leaveRow (ui-section-studio.ts:7399,7432).
    function clearRow(node) {
      if (!node.layout || node.layout.row === undefined) return;
      delete node.layout.row;
      if (!Object.keys(node.layout).length) delete node.layout;
    }
    function leaveSiblingRow(ref) {
      var row = ref.node.layout && ref.node.layout.row;
      if (typeof row !== 'string' || !row) return;
      clearRow(ref.node);
      var others = ref.list.filter(function (node) { return node && node.layout && node.layout.row === row; });
      if (others.length === 1) clearRow(others[0]);
    }
    function changed(qid) {
      studio.afterModelChange();
      studio.select(qid);
    }
    tools.addEventListener('click', function (event) {
      var button = event.target.closest('[data-outline-act], [data-outline-wrap]');
      if (!button || button.disabled) return;
      var action = button.getAttribute('data-outline-act');
      if (action === 'undo') { studio.undo(); return; }
      if (action === 'redo') { studio.redo(); return; }
      var selection = arrangement(studio.selected());
      if (!selection) return;
      var ref = selection.ref, qid = ref.node.question_id;
      var type = button.getAttribute('data-outline-wrap');
      if (action === 'duplicate') { studio.duplicate(qid); return; }
      if (action === 'delete') { studio.remove(qid); return; }
      if (type && selection.wrap && types[type] && types[type].container) {
        // Same bare wrapper and newQuestionId as wrapSelection (:7328).
        var newId = 'q_' + Date.now().toString(36) + '_' + Math.floor(Math.random() * 1e6).toString(36);
        leaveSiblingRow(ref);
        ref.list[ref.index] = { type: type, question_id: newId, children: [ref.node] };
        groupMenu.open = false;
        changed(newId);
      } else if (action === 'ungroup' && selection.ungroup) {
        // ungroupSelection (:5444) lifts all children in order, then selects the first.
        var children = ref.node.children;
        leaveSiblingRow(ref);
        children.forEach(clearRow);
        ref.list.splice.apply(ref.list, [ref.index, 1].concat(children));
        changed(children[0].question_id);
      } else if (action === 'move-out' && selection.moveOut) {
        leaveSiblingRow(ref);
        ref.list.splice(ref.index, 1);
        ref.parent.list.splice(ref.parent.index + 1, 0, ref.node);
        changed(qid);
      }
    });
    moveInto.addEventListener('change', function () {
      var id = moveInto.value;
      moveInto.value = '';
      var selection = arrangement(studio.selected());
      if (!id || !selection) return;
      var ref = selection.ref;
      var group = selection.targets.find(function (target) { return target.node.question_id === id; });
      if (!group) return;
      // moveIntoContainer (:7234) appends to the chosen group.
      leaveSiblingRow(ref);
      ref.list.splice(ref.index, 1);
      if (!group.node.children) group.node.children = [];
      group.node.children.push(ref.node);
      changed(ref.node.question_id);
    });
    studio.on('select', syncSelection);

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
      if (!selected || !entryName(selected) || (duplicate && (!duplicateButton || duplicateButton.disabled))) return;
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

    // onCanvasKeyDown (ui-section-studio.ts:17757) handles Delete and moves
    // with the arrow keys. Protect kept parts there and leave text editing native.
    function guardCanvasKey(event) {
      if (!deleteKey(event) && event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      if (editingField(event.target)) {
        if (deleteKey(event)) event.stopPropagation();
        return;
      }
      var selected = studio.selected && studio.selected();
      if (selected && !entryName(selected)) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    function canvasShortcut(event) { partShortcut(event, false); }
    var surface = document.getElementById('lg-studio-canvas');
    if (surface) {
      surface.addEventListener('keydown', guardCanvasKey, true);
      surface.addEventListener('keydown', canvasShortcut);
    }
    var frame = document.getElementById('lg-studio-canvas-frame');
    function bindFrameKeys() {
      var doc = frame.contentDocument;
      if (doc && doc.body) {
        doc.body.addEventListener('keydown', guardCanvasKey);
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
        var rows = rowsByPath[issue.path];
        if (!rows || rows[0].getAttribute('data-outline-qid') !== issue.qid) rows = issue.qid && rowsById[issue.qid];
        var text = issue.choice ? issue.choice + ' — ' + issue.message : issue.message;
        if (!rows) { messages.push(text); return; }
        rows.forEach(function (row) {
          var mark = rowLabel(text, issue.qid);
          mark.setAttribute('data-outline-issue', '');
          row.appendChild(mark);
        });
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
      refreshParts(state);
      idleText = state.public_id ? 'Checking…' : 'Save to check';
      if (state.public_id) checked = [];
      scheduleCheck(state.public_id);
      renderIssues();
      // markDirty emits change before the Studio repaints its structural-only chip.
      // Preserve that button's Validation drawer action and finish its label before paint.
      if (topChip) Promise.resolve().then(syncTopChip);
      // historyPush updates the island's buttons after markDirty emits change.
      Promise.resolve().then(syncHistory);
    }
    studio.on('change', change);
    var saveButton = document.getElementById('lg-section-save');
    if (saveButton) {
      saveButton.addEventListener('click', function (event) {
        var back = document.querySelector('[data-insp-back]');
        var entryId = back && back.parentNode.getAttribute('data-insp-entry');
        if (entryId !== 'part-answer-toast' && entryId !== 'part-popup') return;
        // Use the untouched-view Save rule from inspector/engine.ts:1403–1410.
        // A full section PATCH here could overwrite a newer edit from another Studio.
        if (!studio.state().public_id || dirty || inspector.canSave()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      }, true);
      saveButton.addEventListener('click', function () {
        // The Studio's earlier click handler has collected the submitted tree and disabled Save.
        // A response may arrive after the operator moves a part to another row.
        if (saveButton.disabled) pendingSave = { version: revision, content: JSON.parse(JSON.stringify(studio.state().content)) };
      });
    }
    studio.on('save-refused', function (detail) {
      var state = studio.state();
      var submitted = pendingSave ? pendingSave.content : state.content;
      var editedSinceSave = pendingSave && pendingSave.version !== revision;
      pendingSave = null;
      scheduleCheck(editedSinceSave ? state.public_id : null);
      refreshParts(state);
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
    if (quoteId) {
      fetch('/api/admin/leadgen/quotes/' + encodeURIComponent(quoteId) + '/structure', {
        credentials: 'same-origin', headers: { 'Accept': 'application/json' }
      }).then(function (response) {
        if (!response.ok) throw new Error('Funnel outline HTTP ' + response.status);
        return response.json();
      }).then(function (tree) {
        structure = tree;
        refreshParts(studio.state());
        renderIssues();
      }).catch(function () {
        structure = null;
        root.querySelector('[data-outline-load-error]').hidden = false;
        refreshParts(studio.state());
        renderIssues();
      });
    }
  }});`,
};
