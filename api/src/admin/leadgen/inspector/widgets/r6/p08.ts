import { SLIDE_TIMES } from "../../../../../public/leadgen/dynamic/l3/options";
import { scratchWidgetOwns, scratchWidgetSource } from "../../../../../public/leadgen/dynamic/r6-p08/scratch-editor";
import { storyEditorScript } from "../../../../../public/leadgen/dynamic/r6-p08/story-editor";
import { stageMotionEditor } from "../../../../../public/leadgen/dynamic/r6-p08/stages-editor";
import { registerInspectorWidget } from "../../adapter";

// Included in the scratch widget's closure. Cache within this editor, dropping a failed
// request so returning to the picker can retry without losing its saved destination.
export const funnelChoicesScript = `
  var p08Choices = new Map();
  function p08FunnelChoices(ctx) {
    var studio = window.__LG_INSPECTOR__.studio;
    var section = ctx.sectionPublicId || (studio && studio.state && studio.state().public_id);
    var quote = ctx.quoteId;
    var key = quote ? 'quote/' + quote : 'section/' + section;
    if (p08Choices.has(key)) return p08Choices.get(key);
    function read(path) {
      return fetch('/api/admin/leadgen/' + path, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
        .then(function (response) {
          if (!response.ok) throw new Error('Could not load this section’s funnel choices.');
          return response.json();
        });
    }
    function owners() {
      if (quote) return Promise.resolve([quote]);
      if (!section) return Promise.resolve([]);
      return read('sections/' + encodeURIComponent(section) + '/usage').then(function (body) {
        var ids = new Set(body.usage.variants.map(function (row) { return row.quote_public_id || row.quote_id; }));
        // A funnel rule may target a section it does not place. Its usage row links to the owning quote.
        body.usage.rules.forEach(function (row) {
          var match = /^\\/admin\\/leadgen\\/quotes\\/([^/]+)\\/edit$/.exec(row.link);
          if (match) ids.add(match[1]);
        });
        return Array.from(ids).filter(Boolean);
      });
    }
    var request = owners().then(function (ids) {
      return Promise.all(ids.map(function (id) { return read('dyn/r6-p08/choices?quote_id=' + encodeURIComponent(id)); }));
    }).then(function (groups) {
      function union(name) {
        var result = new Map();
        groups.forEach(function (group) {
          group[name].forEach(function (option) { if (!result.has(option.id)) result.set(option.id, option); });
        });
        return Array.from(result.values());
      }
      return { popups: union('popups'), screens: union('screens'), prices: union('prices') };
    }).catch(function (error) { p08Choices.delete(key); throw error; });
    p08Choices.set(key, request);
    return request;
  }
`;

const rowEditor = `
  var api = window.__LG_INSPECTOR__;
  var durations = ${JSON.stringify(SLIDE_TIMES)};
  function add(parent, tag, text) {
    var el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    parent.appendChild(el);
    return el;
  }
  function button(parent, text, label, click) {
    var el = add(parent, 'button', text);
    el.setAttribute('type', 'button');
    el.className = 'btn btn-sm btn-outline';
    el.setAttribute('aria-label', label);
    el.addEventListener('click', click);
    return el;
  }
  function renderRows(slot, view, focusIndex) {
    var rows = view.rows;
    slot.textContent = '';
    var scroll = add(slot, 'div');
    scroll.style.overflowX = 'auto';
    var table = add(scroll, 'table');
    table.setAttribute('aria-label', view.story ? 'Slides' : 'Stages');
    var heading = add(add(table, 'thead'), 'tr');
    view.columns.forEach(function (col) { add(heading, 'th', col[1]).setAttribute('scope', 'col'); });
    add(heading, 'th', 'Actions').setAttribute('scope', 'col');
    var body = add(table, 'tbody');
    function changeRows(focus) {
      view.changed = true;
      renderRows(slot, view, focus);
      api.onInput(view.id);
    }
    rows.forEach(function (row, index) {
      var tr = add(body, 'tr');
      var number = index + 1;
      view.columns.forEach(function (col) {
        var td = add(tr, 'td');
        var key = col[0], label = col[1];
        var input = add(td, key === 'time' ? 'select' : key === 'text' ? 'textarea' : 'input');
        if (key === 'time') {
          add(input, 'option', 'Default (' + view.duration + ' s)').setAttribute('value', '');
          durations.forEach(function (n) { add(input, 'option', n + ' s').setAttribute('value', String(n)); });
        } else if (key !== 'text') input.setAttribute('type', 'text');
        input.className = 'form-input';
        input.setAttribute('aria-label', label + ' ' + number);
        input.setAttribute('data-p08-column', key);
        var value = row[key] === undefined ? '' : String(row[key]);
        input.value = value;
        if (key === 'tab' || key === 'title') input.placeholder = 'Stage ' + number;
        else if (key === 'text' && view.story) input.placeholder = 'Slide ' + number;
        if (key === 'text') {
          input.setAttribute('rows', '2');
          input.setAttribute('maxlength', view.story ? '500' : '600');
        } else if (key === 'title' || key === 'tab') input.setAttribute('maxlength', key === 'title' ? '120' : '40');
        function edit() {
          if (slot.p08Rows !== view) return;
          if (key === 'picture' || key === 'time') {
            if (!input.value) delete row[key];
            else row[key] = key === 'time' ? Number(input.value) : input.value;
          } else row[key] = input.value;
          view.changed = true;
        }
        if (key === 'picture') {
          input.readOnly = true;
          button(td, 'Choose', 'Choose picture ' + number, function () {
            openMediaPicker({ input: input, onpick: function () {
              if (slot.p08Rows !== view || input.closest('[data-insp-widget-slot]') !== slot ||
                  (panel && slot.closest('[data-insp-entry]') !== panel)) return;
              edit();
              api.onInput(view.id);
            } });
          });
          button(td, 'Clear', 'Clear picture ' + number, function () {
            input.value = ''; edit(); api.onInput(view.id);
          });
        } else {
          input.addEventListener('input', edit);
          input.addEventListener('change', edit);
        }
      });
      var actions = add(tr, 'td');
      var noun = view.story ? 'slide' : 'stage';
      function move(to) {
        rows.splice(to, 0, rows.splice(index, 1)[0]);
        changeRows(to);
      }
      button(actions, '↑', 'Move ' + noun + ' ' + number + ' up', function () { move(index - 1); }).disabled = index === 0;
      button(actions, '↓', 'Move ' + noun + ' ' + number + ' down', function () { move(index + 1); }).disabled = number === rows.length;
      button(actions, 'Remove', 'Remove ' + noun + ' ' + number, function () {
        rows.splice(index, 1); changeRows(Math.min(index, rows.length - 1));
      }).disabled = rows.length <= (view.story ? 1 : 2);
    });
    var addLabel = view.story ? '+ Add slide' : '+ Add stage';
    button(slot, addLabel, addLabel, function () {
      rows.push(view.story ? { text: '' } : { tab: '', title: '', text: '' });
      changeRows(rows.length - 1);
    }).disabled = rows.length >= (view.story ? 50 : 8);
    if (focusIndex !== undefined) {
      var focusRow = body.children[focusIndex];
      var field = focusRow && focusRow.querySelector(view.story ? 'textarea' : 'input');
      if (field) field.focus();
    }
  }

  var rowsEditor = {
    populate: function (record, slot, ctx) {
      var story = ctx.config.mode === 'story-rows';
      var path = story ? 'props.slides' : 'props.stages';
      var stored = readPath(record, path);
      var duration = readPath(record, 'props.dyn.show_as.autoplay_s') || 3;
      var previous = slot.p08Rows;
      var owner = sessions[ctx.owner].owner;
      if (previous && previous.owner === owner && previous.duration === duration &&
          JSON.stringify(previous.rows) === JSON.stringify(stored)) return;
      var view = slot.p08Rows = { story: story, owner: owner, id: ctx.controlId, duration: duration,
        path: path, changed: false, rows: Array.isArray(stored) ? cloneRecord(stored) : [],
        columns: story ? [['picture','Picture'],['text','Text'],['time','Stays']]
          : [['tab','Tab'],['picture','Picture'],['title','Title'],['text','Text']] };
      renderRows(slot, view);
    },
    collect: function (scratch, slot) {
      var view = slot.p08Rows;
      if (view && view.changed && JSON.stringify(view.rows) !== JSON.stringify(readPath(scratch, view.path))) {
        writePath(scratch, view.path, view.rows);
      }
    }
  };
  var stageSettings = ${stageMotionEditor};
  function editor(ctx) {
    var mode = ctx.config.mode;
    return mode === 'story-rows' || mode === 'stage-rows' ? rowsEditor : stageSettings;
  }
  api.widget('r6-p08', {
    mount: function (slot, ctx) {
      var impl = editor(ctx);
      if (impl.mount) impl.mount(slot, ctx);
    },
    populate: function (record, slot, ctx) { editor(ctx).populate(record, slot, ctx); },
    collect: function (record, slot, ctx) { editor(ctx).collect(record, slot, ctx); }
  });
`;

registerInspectorWidget({
  id: "r6-p08", lane: "4", owns: [],
  source: { kind: "script", html: () => "", script: rowEditor },
});

registerInspectorWidget({
  id: "r6-p08-2", lane: "6a", owns: scratchWidgetOwns, source: scratchWidgetSource(funnelChoicesScript),
});
registerInspectorWidget({
  id: "r6-p08-3", lane: "7a", owns: [],
  source: { kind: "script", html: () => "", script: storyEditorScript },
});
