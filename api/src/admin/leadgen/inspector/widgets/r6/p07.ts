import { FUNNEL_TOKEN_ROLES, funnelTokenRoleLabel } from "../../../../../public/leadgen/designs/theme";
import { SCROLL_TIMES, SLIDE_CHANGE_TIMES, SLIDE_TIMES } from "../../../../../public/leadgen/dynamic/l3/options";
import { paintLayoutCanvas } from "../../../../../public/leadgen/dynamic/r6-p07/canvas";
import { rankBarCss, rankBarWidth } from "../../../../../public/leadgen/dynamic/l3/rank-bar";
import { embedFn } from "../../../embed-fn";
import { registerInspectorWidget } from "../../adapter";
import { CATALOGUE } from "../../catalogue.generated";
import { renderControl } from "../../render";
import type { CatalogueControl } from "../../types";
import { IDS } from "./p07-ids";

// Use the catalogue renderer for the picture artwork, chip labels and order. The
// widget owns collection because these choices switch between stored groups.
let renderedTemplates: string | undefined;
function buttonTemplates(): string {
  if (renderedTemplates) return renderedTemplates;
  const templates: Record<string, string> = {};
  function visit(control: CatalogueControl) {
    control.items?.forEach(visit);
    if (!/\/(show-the-parts-as|columns-appear|tiles-appear|scratch-cover|slides-move|ranked-list-order)$/.test(control.id)) return;
    const row = renderControl(control, { kind: "scalar", owner: "part", path: "", key: "" });
    const start = row.indexOf('<div class="studio-segmented');
    if (start < 0) throw new Error("Missing catalogue choices for " + control.id);
    templates[control.id] = row.slice(start, row.indexOf("</div>", start) + 6);
  }
  CATALOGUE.filter(e => ["part-columns", "part-grid", "part-slides"].includes(e.id)).forEach(e => e.controls.forEach(visit));
  return renderedTemplates = JSON.stringify(templates);
}

const controls = String.raw`
  function selectBox(label) {
    var input = document.createElement('select');
    input.className = 'form-select';
    input.setAttribute('aria-label', label);
    return input;
  }
  function option(input, value, label) {
    var item = document.createElement('option');
    item.setAttribute('value', String(value));
    item.textContent = label;
    input.appendChild(item);
  }
  function picked(slot) {
    var button = slot.querySelector('[data-insp-option][aria-pressed="true"]');
    return button && button.getAttribute('data-insp-option');
  }
  function buttons(slot, ctx, value, change) {
    slot.innerHTML = templates[ctx.controlId];
    var choices = slot.querySelectorAll('[data-insp-option]');
    function select(label) {
      Array.prototype.forEach.call(choices, function (button) {
        button.setAttribute('aria-pressed', String(button.getAttribute('data-insp-option') === label));
      });
    }
    select(value);
    Array.prototype.forEach.call(choices, function (button) {
      button.addEventListener('click', function () {
        var label = button.getAttribute('data-insp-option');
        if (button.disabled || picked(slot) === label) return;
        select(label);
        if (change) change(label);
        onInput(ctx.controlId);
      });
    });
  }
  function dynOf(record) { return record.props && record.props.dyn || {}; }
  function group(record, name) {
    record.props = record.props || {};
    record.props.dyn = record.props.dyn || {};
    return record.props.dyn[name] || (record.props.dyn[name] = {});
  }
  function clean(record, name) {
    var dyn = dynOf(record);
    if (dyn[name] && !Object.keys(dyn[name]).length) delete dyn[name];
  }
`;

const modeScript = String.raw`
  function display(dyn) {
    if (dyn.over_picture) return 'Over picture';
    if (dyn.scratch) return 'Scratch to reveal';
    if (dyn.steps) return 'Steps';
    return dyn.limit && dyn.limit.ranked ? 'Ranked list' : 'List';
  }
  function firstPicture(record) {
    return (record.children || []).some(function (node) { return node.type === 'ImageBlock'; });
  }
  function changeDisplay(record, choice) {
    var dyn = dynOf(record);
    if (display(dyn) === choice) return;
    if (choice !== 'Over picture') delete dyn.over_picture;
    if (choice !== 'Scratch to reveal') delete dyn.scratch;
    if (choice !== 'Steps') delete dyn.steps;
    if (choice !== 'Ranked list' && dyn.limit) {
      ['ranked', 'colour_by_position', 'rank_colours', 'bar_behind_label', 'tap_order', 'tap_rows'].forEach(function (key) { delete dyn.limit[key]; });
      clean(record, 'limit');
    }
    if (choice === 'Ranked list') group(record, 'limit').ranked = true;
    if (choice === 'Over picture') group(record, 'over_picture').picture = 'first';
    if (choice === 'Steps') group(record, 'steps');
    if (choice === 'Scratch to reveal') group(record, 'scratch').cover = firstPicture(record) ? 'picture' : 'brand_primary';
  }
  function relevantRows() {
    if (!panel) return;
    var entry = panel.getAttribute('data-insp-entry');
    function toggle(id, show) {
      var field = fields[entry + '/' + id];
      if (field) field.hidden = !show;
    }
    if (entry === 'part-slides') {
      var stepped = readControl(entry + '/animation/slides-move') === 'One at a time';
      var transition = readControl(entry + '/animation/slide-change');
      var tabs = stepped && readControl(entry + '/style/move-between-slides-with') === 'Tabs';
      toggle('style/tab-track-colour', tabs);
      toggle('style/tab-track-border', tabs);
      toggle('animation/fade-rise', stepped && transition === 'Fade' && !readControl(entry + '/style/next-slide-peeks-in'));
      toggle('animation/time-for-one-full-round-continuous-scroll', !stepped);
      toggle('animation/time-on-each-slide-optional', stepped);
      toggle('animation/slide-change-takes', stepped && !!transition && transition !== 'Funnel default');
      ['content/tab-labels-when-moving-with-tabs', 'content/continue-label-on-the-last-slide',
       'style/move-between-slides-with', 'animation/slide-change', 'animation/auto-play-every',
       'action/continue-goes-through-the-slides-first'].forEach(function (id) { toggle(id, stepped); });
      toggle('style/next-slide-peeks-in', stepped && !readControl(entry + '/animation/wait-before-the-first-slide'));
      toggle('animation/wait-before-the-first-slide', stepped && !readControl(entry + '/style/next-slide-peeks-in'));
      return;
    }
    var mode = readControl(entry + '/content/show-the-parts-as');
    var prefix = 'content/settings-for-the-chosen-way/';
    var colours = mode === 'Ranked list' && readControl(entry + '/' + prefix + 'ranked-list-colour-by-position');
    for (var rank = 1; rank <= 5; rank++) toggle(prefix + 'rank-' + rank + '-colour', colours);
    if (entry !== 'part-grid' && entry !== 'part-columns') return;
    toggle(prefix + 'steps-line-between-the-steps', mode === 'Steps');
    toggle(prefix + 'scratch-cover', mode === 'Scratch to reveal');
    toggle(prefix + 'scratch-when-revealed-open', mode === 'Scratch to reveal');
    toggle(prefix + 'ranked-list-order', mode === 'Ranked list');
    var byAnswer = readControl(entry + '/' + prefix + 'ranked-list-order') === 'By the tap order of an answer';
    toggle(prefix + 'ranked-list-multi-choice-answer', mode === 'Ranked list' && byAnswer);
    var pick = mode === 'Scratch to reveal' ? 'scratch-when-revealed-open'
      : mode === 'Ranked list' && byAnswer ? 'ranked-list-order' : null;
    var row = pick && fields[entry + '/' + prefix + pick];
    var slot = row && row.querySelector('[data-insp-widget-slot]');
    if (slot && slot.p07Load) slot.p07Load();
  }
  var canvasUpdate;
  function layoutSelected() {
    return panel && ['part-grid', 'part-columns', 'part-card', 'part-group', 'part-slides', 'part-foldout', 'part-sticky'].indexOf(panel.getAttribute('data-insp-entry')) !== -1;
  }
  // The canvas painter also draws the Slider's track (T320), so its unsaved edit is read too.
  function drawnSelected() { return layoutSelected() || !!panel && panel.getAttribute('data-insp-entry') === 'part-slider'; }
  function layoutEdited(event) {
    if (event.target.closest('[data-insp-control^="screen-settings/look/keep-on-top-while-scrolling"]')) {
      if (canvasUpdate) canvasUpdate();
      return;
    }
    if (!drawnSelected() || event.target.closest('[data-insp-entry]') !== panel || !event.target.closest('[data-insp-control]')) return;
    if (layoutSelected()) relevantRows();
    if (canvasUpdate) canvasUpdate();
  }
  // The root's ordinary handlers collect the edit first. A global changes
  // subscriber would also force eager collection in unrelated inspectors.
  ['click', 'input', 'change'].forEach(function (name) { root.addEventListener(name, layoutEdited); });
  inspector.on('populate', relevantRows);
  widget('r6-p07', {
    populate: function (record, slot, ctx) {
      var dyn = dynOf(record), setting = ctx.config.setting;
      var one = record.type === 'Columns' ? 'Left then right' : 'One by one';
      var all = record.type === 'Columns' ? 'Together' : 'All at once';
      var cover = dyn.scratch && dyn.scratch.cover || (firstPicture(record) ? 'picture' : 'brand_primary');
      var initial = setting === 'display' ? display(dyn)
        : setting === 'reveal' ? (dyn.limit && dyn.limit.reveal ? one : all)
        : setting === 'move' ? (dyn.show_as && dyn.show_as.scroll_s ? 'Continuous scroll' : 'One at a time')
        : cover === 'picture' ? 'The first picture inside' : 'A theme colour';
      buttons(slot, ctx, initial, function (choice) {
        if (setting === 'cover') slot.querySelector('select').hidden = choice !== 'A theme colour';
      });
      if (setting === 'cover') {
        var roles = selectBox('Cover colour');
        roleOptions.forEach(function (pair) { option(roles, pair[0], pair[1]); });
        roles.setAttribute('data-insp-colour-pick', '');
        setColour(roles, cover === 'picture' ? 'brand_primary' : cover);
        roles.hidden = cover === 'picture';
        slot.appendChild(roles);
        if (!firstPicture(record)) {
          var picture = slot.querySelector('[data-insp-option="The first picture inside"]');
          picture.disabled = true;
          picture.title = 'Add a picture inside this container to use it as the cover.';
        }
      }
    },
    collect: function (record, slot, ctx) {
      var setting = ctx.config.setting, choice = picked(slot);
      if (!choice) return;
      if (setting === 'display') { changeDisplay(record, choice); return; }
      if (setting === 'cover') {
        var scratch = dynOf(record).scratch;
        if (scratch) scratch.cover = choice === 'The first picture inside' ? 'picture' : slot.querySelector('select').value;
        return;
      }
      if (setting === 'reveal') {
        if (choice === 'One by one' || choice === 'Left then right') group(record, 'limit').reveal = 'one_by_one';
        else if (dynOf(record).limit) {
          delete record.props.dyn.limit.reveal;
          delete record.props.dyn.limit.gap_s;
          clean(record, 'limit');
        }
        return;
      }
      var dyn = dynOf(record), show = dyn.show_as;
      if (!show || show.mode !== 'slides') return;
      if (choice === 'One at a time') { delete show.scroll_s; return; }
      if (show.scroll_s) return;
      incompatible.forEach(function (key) { delete show[key]; });
      show.scroll_s = 30;
    }
  });
`;

// Each picker follows the section's actual usages. A saved target stays visible
// while requests run, when an earlier target has been removed, or on a failed read.
const pickerScript = String.raw`
  var requests = new Map();
  function json(url) {
    if (!requests.has(url)) requests.set(url, Promise.resolve().then(function () { return fetch(url); })
      .then(function (res) {
        if (!res.ok) throw new Error('Could not read this funnel.');
        return res.json();
      }).catch(function (error) { requests.delete(url); throw error; }));
    return requests.get(url);
  }
  function quotes(ctx) {
    var requested = ctx.quoteId || (window.location && new URLSearchParams(window.location.search).get('quote_id'));
    if (requested) return Promise.resolve([requested]);
    var editor = document.getElementById('lg-section-editor');
    var section = editor && editor.getAttribute('data-section-public-id');
    if (!section) return Promise.resolve([]);
    return json('/api/admin/leadgen/sections/' + encodeURIComponent(section) + '/usage').then(function (data) {
      var usage = data.usage || {};
      return Array.from(new Set((usage.variants || []).concat(usage.rules || [])
        .map(function (row) {
          var rule = typeof row.link === 'string' && /^\/admin\/leadgen\/quotes\/([^/]+)\/edit$/.exec(row.link);
          return row.quote_public_id || row.quote_id || (rule && rule[1]);
        }).filter(Boolean)));
    });
  }
  function targets(ctx, popup) {
    return quotes(ctx).then(function (ids) {
      return Promise.all(ids.map(function (id) {
        return json('/api/admin/leadgen/dyn/' + (popup ? 'screens' : 'l1/variables') + '?quote_id=' + encodeURIComponent(id));
      }));
    }).then(function (responses) {
      var items = new Map();
      responses.forEach(function (data) {
        (popup ? data.screens || [] : data.answers || []).forEach(function (item) {
          if (!item.id || (popup ? item.popup !== true : !item.multiChoice)) return;
          if (!items.has(item.id)) items.set(item.id, {
            label: item.name || item.label || item.headline || item.id, choices: new Map()
          });
          var stored = items.get(item.id);
          (item.choices || []).forEach(function (v) { stored.choices.set(v.value, v.label); });
        });
      });
      return items;
    });
  }
  function fill(select, label, items, value) {
    select.setAttribute('data-entry-list', '');
    select.textContent = '';
    option(select, '', label);
    items.forEach(function (item, id) { option(select, id, item.label); });
    if (value && !items.has(value)) option(select, value, value);
    select.value = value;
  }
  widget('r6-p07-2', {
    populate: function (record, slot, ctx) {
      var popup = ctx.config.setting === 'popup';
      var dyn = dynOf(record), limit = dyn.limit || {};
      var selected = popup ? (dyn.scratch || {}).popup || '' : limit.tap_order || '';
      var draft = { selected: selected, saved: selected, links: Object.assign(Object.create(null), limit.tap_rows), changedLinks: false };
      slot.p07Picker = draft;
      slot.textContent = '';
      var field, select;
      if (popup) {
        field = slot;
        select = selectBox('Scratch · when revealed open');
        field.appendChild(select);
      } else {
        field = ctx.covered[ctx.controlId.replace(/ranked-list-order$/, 'ranked-list-multi-choice-answer')];
        select = field.querySelector('select');
        buttons(slot, ctx, selected ? 'By the tap order of an answer' : 'As built');
      }
      var empty = popup ? 'No pop-up' : 'Choose an earlier answer';
      var items = new Map(), pending = false, ready = false;
      fill(select, empty, items, selected);
      var links = field.querySelector('[data-rank-links]');
      if (!links) { links = document.createElement('div'); links.setAttribute('data-rank-links', ''); field.appendChild(links); }
      function showLinks() {
        links.textContent = '';
        if (popup || !draft.selected) return;
        var target = items.get(draft.selected);
        if (!target) return;
        (record.children || []).forEach(function (child, index) {
          var label = document.createElement('label');
          var item = child.props && (child.props.text || child.props.label);
          label.textContent = item || 'Item ' + (index + 1);
          var selectItem = selectBox('Show ' + label.textContent);
          option(selectItem, '', 'Always');
          target.choices.forEach(function (caption, value) { option(selectItem, value, caption); });
          var saved = draft.links[child.question_id] || '';
          if (saved && !target.choices.has(saved)) option(selectItem, saved, saved);
          selectItem.value = saved;
          selectItem.addEventListener('change', function () {
            if (selectItem.value) draft.links[child.question_id] = selectItem.value;
            else delete draft.links[child.question_id];
            draft.changedLinks = true;
          });
          label.appendChild(selectItem);
          links.appendChild(label);
        });
      }
      // The covered select survives part switches. Replace its handler with this
      // selection's handler, so an old slot cannot write into the new draft.
      if (select.p07Change) select.removeEventListener('change', select.p07Change);
      select.p07Change = function () {
        if (draft.selected !== select.value && !popup) {
          draft.links = Object.assign(Object.create(null), select.value === draft.saved ? limit.tap_rows : null);
          draft.changedLinks = select.value !== draft.saved;
        }
        draft.selected = select.value;
        showLinks();
      };
      select.addEventListener('change', select.p07Change);
      var status = slot.querySelector('[role="status"]') || document.createElement('small');
      status.setAttribute('role', 'status');
      slot.appendChild(status);
      slot.p07Load = function () {
        if (pending || ready || typeof fetch !== 'function') return;
        pending = true;
        targets(ctx, popup).then(function (loaded) {
          if (slot.p07Picker !== draft) return;
          items = loaded; ready = true;
          fill(select, empty, items, draft.selected);
          showLinks();
          status.textContent = items.size ? '' : popup ? 'No pop-ups are attached to the funnels using this section.'
            : 'These funnels have no multi-choice answers.';
        }, function () {
          if (slot.p07Picker === draft) status.textContent = 'Could not load the choices. Reopen the picker to retry.';
        }).finally(function () { pending = false; });
      };
    },
    collect: function (record, slot, ctx) {
      var draft = slot.p07Picker, dyn = dynOf(record);
      if (!draft) return;
      if (ctx.config.setting === 'popup') {
        if (!dyn.scratch || draft.selected === draft.saved) return;
        if (draft.selected) dyn.scratch.popup = draft.selected;
        else delete dyn.scratch.popup;
        return;
      }
      var limit = dyn.limit;
      if (!limit || !limit.ranked) return;
      if (picked(slot) === 'As built') {
        delete limit.tap_order;
        delete limit.tap_rows;
      } else if (draft.selected) {
        limit.tap_order = draft.selected;
        if (draft.changedLinks) {
          if (Object.keys(draft.links).length) limit.tap_rows = Object.assign({}, draft.links);
          else delete limit.tap_rows;
        }
      }
    }
  });
`;

const timingScript = String.raw`
  function seconds(label, allowed, value, fallback, optional) {
    var input = selectBox(label);
    if (optional) option(input, '', optional);
    allowed.forEach(function (n) { option(input, n, n + ' s'); });
    input.value = value === undefined ? fallback : String(value);
    return input;
  }
  widget('r6-p07-3', {
    populate: function (record, slot, ctx) {
      slot.textContent = '';
      var dyn = dynOf(record), show = dyn.show_as || {}, setting = ctx.config.setting;
      if (setting === 'room') {
        var room = document.createElement('input');
        room.type = 'checkbox';
        room.setAttribute('type', 'checkbox');
        room.setAttribute('role', 'switch');
        room.setAttribute('aria-label', 'Leave room so nothing is covered (footer, last part, phone edge)');
        room.checked = !dyn.stick || dyn.stick.leave_room !== false;
        slot.p07RoomOn = room.checked;
        slot.appendChild(room);
      } else if (setting === 'times') {
        var table = document.createElement('table');
        table.innerHTML = '<thead><tr><th>Slide</th><th>Seconds</th></tr></thead><tbody></tbody>';
        (record.children || []).slice(0, 50).forEach(function (_, index) {
          var row = document.createElement('tr');
          var name = document.createElement('th');
          name.setAttribute('scope', 'row');
          name.textContent = String(index + 1);
          var cell = document.createElement('td');
          var input = seconds('Slide ' + (index + 1) + ' time', times, (show.times || [])[index] || undefined, '', 'Auto-play time');
          input.p07InitialTime = input.value;
          cell.appendChild(input);
          row.appendChild(name); row.appendChild(cell); table.querySelector('tbody').appendChild(row);
        });
        slot.appendChild(table);
      } else {
        slot.appendChild(setting === 'round' ? seconds('Time for one full round (continuous scroll)', rounds, show.scroll_s, '30')
          : seconds('Slide change takes', durations, show.transition_s, '', 'Funnel default'));
      }
    },
    collect: function (record, slot, ctx) {
      var dyn = dynOf(record), setting = ctx.config.setting;
      if (setting === 'room') {
        var checked = slot.querySelector('input').checked;
        if (!dyn.stick || checked === slot.p07RoomOn) return;
        if (checked) delete dyn.stick.leave_room;
        else dyn.stick.leave_room = false;
        return;
      }
      var show = dyn.show_as;
      if (!show || show.mode !== 'slides') return;
      if (setting === 'round') {
        if (show.scroll_s) show.scroll_s = Number(slot.querySelector('select').value);
      } else if (!show.scroll_s && setting === 'duration' && show.transition) {
        var value = slot.querySelector('select').value;
        if (value) show.transition_s = Number(value);
        else delete show.transition_s;
      } else if (!show.scroll_s && setting === 'times') {
        var saved = (show.times || []).slice();
        var clearedLast = false;
        Array.prototype.forEach.call(slot.querySelectorAll('select'), function (input, index) {
          if (input.value === input.p07InitialTime) return;
          var value = Number(input.value);
          if (value || index < saved.length) {
            while (saved.length < index) saved.push(0);
            saved[index] = value;
            if (!value && index === saved.length - 1) clearedLast = true;
          }
        });
        if (clearedLast) while (saved.length && !saved[saved.length - 1]) saved.pop();
        if (saved.length) show.times = saved;
        else delete show.times;
      }
    }
  });
`;

const stepFields = ["nav", "peek", "autoplay_s", "labels", "continue_through", "last_label", "times", "transition",
  "transition_s", "start_s", "fade_rise_px", "tab_track_colour", "tab_border", "space_between_slides", "dot_tab_colour", "pause_while_touched"];

const canvasScript = `
  var editFrame = document.getElementById('lg-studio-canvas-frame');
  if (editFrame && typeof window.requestAnimationFrame === 'function') {
    var drawLayout = ${embedFn(paintLayoutCanvas)};
    var barWidth = ${embedFn(rankBarWidth)};
    function paint(doc, parts, samples) {
      var layout = inspector.layoutPreview && inspector.layoutPreview(parts, inspector.studio.state().public_id, false);
      var release, cancelled;
      function apply(preview) {
        if (!cancelled) release = drawLayout(doc, parts, samples, barWidth, ${JSON.stringify(rankBarCss)}, preview);
      }
      if (layout) layout.then(apply);
      else apply();
      return function () { cancelled = true; if (release) release(); };
    }
    var observer, observed, queued, undo = [];
    function draw() {
      queued = false;
      var studio = inspector.studio;
      if (!studio || !studio.state) return;
      var section = drawnSelected() && studio.draftSection ? studio.draftSection() : studio.state();
      if (!section || !section.content) return;
      var samples = {}, values = document.getElementById('lg-dependency-answers');
      if (values && values.value) {
        try { samples = JSON.parse(values.value) || {}; } catch (_) {}
      }
      undo.forEach(function (release) { release(); });
      undo = [];
      var edit = editFrame.contentDocument;
      var region = edit && edit.getElementById('lg-studio-canvas-render');
      if (region !== observed) {
        if (observer) observer.disconnect();
        observed = region;
        if (region && typeof MutationObserver !== 'undefined') {
          observer = new MutationObserver(scheduleDraw);
          observer.observe(region, {childList: true});
        }
      }
      if (region) undo.push(paint(edit, region.drawnParts || section.content.components || [], samples));
      var review = document.querySelector('.studio-preview-canvas');
      var screen = document.querySelector('[data-preview-screen]');
      if (review && !review.p07Listening) {
        review.p07Listening = true;
        review.addEventListener('load', scheduleDraw);
      }
      if (review && review.contentDocument && (review.mergedParts || !screen || !screen.value || screen.value === studio.state().public_id)) {
        undo.push(paint(review.contentDocument, review.mergedParts || section.content.components || [], samples));
      }
    }
    function scheduleDraw() {
      if (!queued) { queued = true; window.requestAnimationFrame(draw); }
    }
    editFrame.addEventListener('load', scheduleDraw);
    document.addEventListener('change', function (e) {
      if (e.target && e.target.matches && e.target.matches('[data-frame-pick-quote],[data-preview-in]')) scheduleDraw();
    });
    canvasUpdate = scheduleDraw;
    inspector.on('populate', scheduleDraw);
    scheduleDraw();
  }`;
registerInspectorWidget({
  id: IDS[0], lane: "4", owns: ["steps", "limit", "over_picture", "scratch", "show_as", "display_details"].map(key => "props.dyn." + key),
  source: { kind: "script", html: () => "", get script() {
    return "var templates = " + buttonTemplates() + ";var incompatible = " + JSON.stringify(stepFields)
      + ";var roleOptions = " + JSON.stringify(FUNNEL_TOKEN_ROLES.map(role => [role, funnelTokenRoleLabel(role)])) + ";" + controls + modeScript + canvasScript;
  } },
});
registerInspectorWidget({
  id: IDS[1], lane: "4", owns: ["props.dyn.limit.tap_order", "props.dyn.limit.tap_rows", "props.dyn.scratch.popup"],
  source: { kind: "script", html: () => "", get script() { return "var templates = " + buttonTemplates() + ";" + controls + pickerScript; } },
});
registerInspectorWidget({
  id: IDS[2], lane: "4", owns: ["props.dyn.show_as.scroll_s", "props.dyn.show_as.transition_s", "props.dyn.show_as.times", "props.dyn.stick.leave_room"],
  source: { kind: "script", html: () => "", script: "var times = " + JSON.stringify(SLIDE_TIMES) + ";var rounds = " + JSON.stringify(SCROLL_TIMES)
    + ";var durations = " + JSON.stringify(SLIDE_CHANGE_TIMES) + ";" + controls + timingScript },
});
