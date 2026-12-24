import type { InspectorWidgetDef } from "../../../../admin/leadgen/inspector/types";
import { ICON_LIST_ICONS } from "../iconlist/icons";
import { iconListCss } from "../iconlist/client/css";
import { iconlistStyleCss } from "./iconlist-styles";

const itemsPath = "props.dyn.icon_list.items";
const iconNames = Object.keys(ICON_LIST_ICONS).filter(name => name !== "none");
const itemsTable = `<table style="width:100%;table-layout:fixed"><thead><tr><th scope="col">Icon</th><th scope="col">Title</th><th scope="col">Line under</th></tr></thead><tbody data-p05-items></tbody></table>
<button type="button" class="btn btn-sm btn-outline" data-p05-add-item>+ Add item</button>
<button type="button" class="btn btn-sm btn-outline" data-p05-toggle-paste>Paste a list</button>
<div data-p05-paste-panel hidden><label>One item per line<textarea class="form-input" aria-label="One item per line"></textarea></label>
<button type="button" class="btn btn-sm btn-outline" data-p05-paste>Add items</button></div>
<p class="form-help" role="status" data-p05-item-message></p>`;

export const iconlistWidget: InspectorWidgetDef = {
  id: "r6-p05-3",
  lane: "4",
  owns: [itemsPath],
  source: {
    kind: "script",
    html: () => "",
    script: String.raw`
  var path = ${JSON.stringify(itemsPath)};
  var glyphs = ${JSON.stringify(ICON_LIST_ICONS)};
  var icons = ${JSON.stringify(iconNames)};

  // Canvas markup is replaced by the section preview endpoint. Rich items
  // belong to the existing icon_list group, including when it is the only
  // saved group and no P05 look is present to run a previewMarkup hook.
  function bindIconCanvas() {
    var frame = document.getElementById('lg-studio-canvas-frame');
    if (!frame || typeof MutationObserver === 'undefined' || typeof findRef !== 'function') return;
    var observer;
    function connect() {
      if (observer) observer.disconnect();
      var doc = frame.contentDocument;
      var region = doc && doc.getElementById('lg-studio-canvas-render');
      if (!region) return;
      function paint() {
        paintLists(region, function (id) { var ref = findRef(id); return ref && ref.node; });
      }
      observer = new MutationObserver(paint);
      observer.observe(region, { childList: true });
      paint();
    }
    // Another screen, drawn without scripts too (studio/preview.ts names its parts).
    var other = document.querySelector('.studio-preview-canvas');
    if (other) other.addEventListener('load', function () {
      var body = other.contentDocument && other.contentDocument.body;
      function find(id, nodes) {
        return (nodes || []).reduce(function (found, node) {
          return found || (node.question_id === id ? node : find(id, node.children));
        }, null);
      }
      if (body) paintLists(body, function (id) { return find(id, other.drawnParts); });
    });
    function paintLists(region, nodeOf) {
        var doc = region.ownerDocument;
        var roots = region.querySelectorAll('p.lg-text-list[data-question-id]');
        Array.prototype.forEach.call(roots, function (root) {
          if (root.hasAttribute('data-p05-list-preview')) return;
          var node = nodeOf(root.getAttribute('data-question-id'));
          var dyn = node && node.props && node.props.dyn;
          var options = dyn && dyn.icon_list;
          // A list with P05 settings is drawn by its previewMarkup (data-p05-list-preview).
          if (!options || !Array.isArray(options.items)) return;
          var style = dyn.icon_list_style || {};
          var original = root.querySelector('.lg-text-li');
          var fallback = original && original.children[0];
          if (!original || !fallback) return;
          var css = doc.getElementById('lg-p05-canvas-list-css');
          if (!css) {
            css = doc.createElement('style');
            css.id = 'lg-p05-canvas-list-css';
            css.textContent = ${JSON.stringify(iconListCss() + iconlistStyleCss)};
            doc.head.appendChild(css);
          }
          root.setAttribute('data-p05-list-preview', '');
          {
            root.textContent = '';
            options.items.slice(0, style.max || 50).forEach(function (item) {
              var row = original.cloneNode(false);
              var icon = item.icon || {};
              var marker = doc.createElement('span');
              marker.className = 'lg-l2-media';
              marker.setAttribute('aria-hidden', 'true');
              if (icon.kind === 'emoji') marker.textContent = icon.emoji;
              else if (icon.kind === 'icon' && Object.prototype.hasOwnProperty.call(glyphs, icon.icon)) {
                marker.innerHTML = glyphs[icon.icon]; // Only the vendored catalogue supplies this SVG.
              } else if (icon.kind === 'picture' && typeof icon.media === 'string' && !/[:?#\\]/.test(icon.media) &&
                  icon.media.split('/').every(function (s) { return s && s !== '.' && s !== '..'; })) {
                var image = doc.createElement('img');
                image.setAttribute('alt', '');
                image.setAttribute('src', '/media/' + icon.media);
                marker.appendChild(image);
              }
              row.appendChild(marker.textContent || marker.children.length ? marker : fallback.cloneNode(true));
              var copy = doc.createElement('span');
              var title = doc.createElement('strong');
              title.textContent = item.title;
              copy.appendChild(title);
              if (item.line) {
                copy.appendChild(doc.createElement('br'));
                var sub = doc.createElement('span');
                sub.textContent = item.line;
                copy.appendChild(sub);
              }
              row.appendChild(copy);
              root.appendChild(row);
            });
          }
        });
    }
    frame.addEventListener('load', connect);
    Promise.resolve().then(connect);
  }
  bindIconCanvas();

  function control(tag, label) {
    var el = document.createElement(tag);
    el.setAttribute('aria-label', label);
    el.className = tag === 'select' ? 'form-select' : 'form-input';
    el.setAttribute('style', 'box-sizing:border-box;width:100%;min-width:0');
    return el;
  }
  function option(select, value, title) {
    var el = document.createElement('option');
    el.value = value;
    el.textContent = title;
    select.appendChild(el);
  }
  function action(parent, label, run) {
    var button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('type', 'button');
    button.className = 'btn btn-sm btn-outline';
    button.textContent = label;
    button.addEventListener('click', run);
    parent.appendChild(button);
    return button;
  }
  function input(cell, label, value, save) {
    var el = control('input', label);
    el.type = 'text';
    el.value = typeof value === 'string' ? value : '';
    el.addEventListener('input', function () { save(el.value); });
    el.addEventListener('change', function () { save(el.value); });
    cell.appendChild(el);
    return el;
  }
  function drawIcon(cell, row, slot) {
    var kind = control('select', 'Icon type');
    [['', 'Default tick'], ['emoji', 'Emoji'], ['icon', 'Icon'], ['picture', 'Picture']].forEach(function (pair) {
      option(kind, pair[0], pair[1]);
    });
    cell.appendChild(kind);
    var detail = document.createElement('div');
    cell.appendChild(detail);
    function draw() {
      detail.textContent = '';
      var current = row.icon || {};
      kind.value = current.kind || '';
      if (current.kind === 'emoji') {
        input(detail, 'Emoji', current.emoji, function (value) { current.emoji = value; });
      } else if (current.kind === 'icon') {
        var select = control('select', 'Icon');
        option(select, '', 'Choose an icon');
        icons.forEach(function (name) { option(select, name, name.replace(/-/g, ' ')); });
        select.value = current.icon || '';
        select.addEventListener('change', function () { current.icon = select.value; });
        detail.appendChild(select);
      } else if (current.kind === 'picture') {
        var key = input(detail, 'Picture', current.media, function (value) { current.media = value; });
        action(detail, 'Choose picture', function () {
          if (typeof openMediaPicker !== 'function') return;
          openMediaPicker({ input: key, onpick: function () {
            // The picker may return after a different part has been selected.
            if (!slot.contains(key)) return;
            current.media = key.value;
            window.__LG_INSPECTOR__.onInput(slot.iconControl);
          } });
        });
      }
    }
    kind.addEventListener('change', function () {
      if (kind.value) row.icon = { kind: kind.value };
      else delete row.icon;
      draw();
    });
    draw();
  }
  function renderRows(slot) {
    var body = slot.querySelector('[data-p05-items]');
    var draft = slot.iconRows;
    body.textContent = '';
    draft.forEach(function (item, index) {
      var row = document.createElement('tr');
      row.setAttribute('data-p05-item', String(index));
      var icon = document.createElement('td');
      var title = document.createElement('td');
      var line = document.createElement('td');
      [icon, title, line].forEach(function (cell) { row.appendChild(cell); });
      body.appendChild(row);
      drawIcon(icon, item, slot);
      input(title, 'Title', item.title, function (value) { item.title = value; });
      var hadLine = Object.prototype.hasOwnProperty.call(item, 'line');
      input(line, 'Line under', item.line, function (value) {
        if (value || hadLine) item.line = value;
        else delete item.line;
      });
      function moveTo(next) {
        draft.splice(index, 1);
        draft.splice(next, 0, item);
        changedRows(slot);
      }
      if (index > 0) action(title, 'Move up', function () { moveTo(index - 1); });
      if (index + 1 < draft.length) action(title, 'Move down', function () { moveTo(index + 1); });
      if (draft.length > 1) action(line, 'Remove', function () { draft.splice(index, 1); changedRows(slot); });
    });
    slot.querySelector('[data-p05-add-item]').disabled = draft.length >= 50;
  }
  function changedRows(slot) {
    renderRows(slot);
    window.__LG_INSPECTOR__.onInput(slot.iconControl);
  }
  function markChoice(slot) {
    Array.prototype.forEach.call(slot.querySelectorAll('[data-p05-choice]'), function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-p05-choice') === slot.choiceValue));
    });
  }
  window.__LG_INSPECTOR__.widget('r6-p05-3', {
    mount: function (slot, ctx) {
      slot.iconControl = ctx.controlId;
      if (ctx.config && ctx.config.options) {
        var choices = document.createElement('div');
        choices.className = 'studio-segmented lg-insp-' + (ctx.config.pictures ? 'pics' : 'chips');
        choices.setAttribute('role', 'group');
        slot.appendChild(choices);
        ctx.config.options.forEach(function (item) {
          var button = action(choices, item.option, function () {
            slot.choiceValue = item.stored;
            slot.choiceEdited = true;
            markChoice(slot);
            window.__LG_INSPECTOR__.onInput(ctx.controlId);
          });
          button.setAttribute('data-insp-option', item.option);
          button.setAttribute('data-p05-choice', item.stored);
          button.setAttribute('aria-label', item.option);
          if (item.mini) {
            var art = document.createElement('span');
            art.setAttribute('data-insp-drawing', '');
            art.setAttribute('aria-hidden', 'true');
            var mini = document.createElement('span');
            mini.className = item.mini;
            for (var i = 0; i < 3; i++) mini.appendChild(document.createElement('span'));
            art.appendChild(mini);
            button.textContent = '';
            button.appendChild(art);
            button.appendChild(document.createTextNode(item.option));
          }
        });
        return;
      }
      var table = document.createElement('div');
      table.innerHTML = ${JSON.stringify(itemsTable)};
      slot.appendChild(table);
      slot.querySelector('[data-p05-add-item]').addEventListener('click', function () {
        if (slot.iconRows.length >= 50) return;
        slot.iconRows.push({ title: '' });
        changedRows(slot);
        var titles = slot.querySelectorAll('[aria-label="Title"]');
        titles[titles.length - 1].focus();
      });
      var panel = slot.querySelector('[data-p05-paste-panel]');
      var text = panel.querySelector('textarea');
      slot.querySelector('[data-p05-toggle-paste]').addEventListener('click', function () {
        panel.hidden = !panel.hidden;
        if (!panel.hidden) text.focus();
      });
      slot.querySelector('[data-p05-paste]').addEventListener('click', function () {
        var list = text.value.split(/\r?\n/).filter(function (line) { return !!line.trim(); });
        if (!list.length) return;
        if (slot.iconRows.length + list.length > 50) {
          slot.querySelector('[data-p05-item-message]').textContent = 'An icon list can contain up to 50 items.';
          return;
        }
        list.forEach(function (line) {
          var fields = line.split('\t');
          var row = { title: fields[0] };
          if (fields.length > 1) row.line = fields.slice(1).join(' ');
          slot.iconRows.push(row);
        });
        text.value = '';
        panel.hidden = true;
        slot.querySelector('[data-p05-item-message]').textContent = '';
        changedRows(slot);
      });
    },
    populate: function (record, slot, ctx) {
      if (ctx.config && ctx.config.options) {
        var selected = readPath(record, ctx.config.path);
        var fallback = ctx.config.fallback;
        // Older TextBlocks have only the newline-and-tick renderer. The
        // library's rich items start at the catalogue's two-across look.
        if (ctx.config.pictures && !readPath(record, 'props.dyn.icon_list.items') &&
            readPath(record, 'props.dyn.icon_list.columns_phones') !== 2) fallback = 'tick_list';
        slot.choiceValue = selected === undefined ? fallback : selected;
        slot.choiceInitial = slot.choiceValue;
        slot.choiceEdited = false;
        markChoice(slot);
        return;
      }
      var stored = readPath(record, path);
      var text = readPath(record, 'props.text');
      var rows = Array.isArray(stored) ? stored : (typeof text === 'string' ? text : '').split('\n').map(function (line) {
        return { title: line };
      });
      slot.iconInitial = JSON.stringify(rows);
      slot.iconRows = JSON.parse(slot.iconInitial);
      slot.querySelector('[data-p05-paste-panel]').hidden = true;
      slot.querySelector('[data-p05-paste-panel] textarea').value = '';
      slot.querySelector('[data-p05-item-message]').textContent = '';
      renderRows(slot);
    },
    collect: function (record, slot, ctx) {
      if (ctx.config && ctx.config.options) {
        if (slot.choiceEdited && slot.choiceValue !== slot.choiceInitial) writePath(record, ctx.config.path, slot.choiceValue);
        return;
      }
      if (JSON.stringify(slot.iconRows) !== slot.iconInitial) writePath(record, path, slot.iconRows);
    }
  });`,
  },
};
