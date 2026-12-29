import { savedDestinationScript } from "../../../dynamic/l2/popup-notes";
import type { InspectorWidgetDef } from "../../types";
import { SIGNAL_ICONS } from "../../../../../public/leadgen/dynamic/l2/shared/signal";
import { LEADGEN_ICONS } from "../../../../../public/leadgen/components/icons.generated";
import { splitLinked, isSafeLinkUrl } from "../../../../../public/leadgen/dynamic/l2/shared/linked-words";
import { embedFn } from "../../../embed-fn";
import { jsonForScriptTag } from "../../../dynamic/l11/connectors-ui";

import { groups as multiUnitGroups } from "../../../dynamic/l2/units";
import { registerInspectorWidget } from "../../adapter";
import { startUnitEs5, takeLookMarkEs5, unitLabelsEs5 } from "./units-es5";
import { PRUNE_DELETED_ANSWER } from "../../../studio/prune-deleted-answer";

const multiUnits = multiUnitGroups.find(group => group.key === "choice_units")!;

const sectionContextReaders = String.raw`  // Use the same two admin readers as the regular picker and where-used report.
  // Several variants may reuse the same quote or auction.
  var reads = new Map();
  function read(url) {
    // A host whose fetch is missing or throws reports a failed read (the row's own message), never a broken panel.
    if (!reads.has(url)) reads.set(url, new Promise(function (resolve) {
      resolve(fetch('/api/admin/leadgen/' + url, { credentials: 'same-origin', headers: { Accept: 'application/json' } }));
    }).then(function (res) {
      if (!res.ok) throw new Error('Could not read this funnel.');
      return res.json();
    }).catch(function (error) { reads.delete(url); throw error; }));
    return reads.get(url);
  }
  function quoteIds(slot, ctx) {
    var query = typeof window.location !== 'undefined' && new URLSearchParams(window.location.search).get('quote_id');
    if (query || ctx.quoteId) return Promise.resolve([query || ctx.quoteId]);
    var host = slot.closest('[data-section-public-id]') || document.querySelector('[data-section-public-id]');
    var studio = window.__LG_INSPECTOR__.studio;
    var state = studio && studio.state && studio.state();
    var section = state && state.public_id || host && host.getAttribute('data-section-public-id');
    if (!section) return Promise.resolve([]);
    return read('sections/' + encodeURIComponent(section) + '/usage').then(function (body) {
      if (!body.usage || !Array.isArray(body.usage.variants)) throw new Error('Could not read section usage.');
      var ids = new Set();
      body.usage.variants.forEach(function (row) {
        var id = row.quote_public_id || row.quote_id;
        if (id) ids.add(String(id));
      });
      (body.usage.rules || []).forEach(function (rule) {
        var match = typeof rule.link === 'string' && /^\/admin\/leadgen\/quotes\/([^/?#]+)\/edit\/?$/.exec(rule.link);
        if (match) ids.add(match[1]);
      });
      return Array.from(ids);
    });
  }
  function readFunnels(slot, ctx, path) {
    return quoteIds(slot, ctx).then(function (ids) {
      return Promise.allSettled(ids.map(function (id) { return read(path(encodeURIComponent(id))); }));
    }).then(function (results) {
      var replies = results.filter(function (result) { return result.status === 'fulfilled'; }).map(function (result) { return result.value; });
      if (!replies.length && results.length) throw new Error('Could not read the funnels using this section.');
      return { replies: replies, incomplete: replies.length < results.length };
    });
  }
`;

// This script runs in the Studio browser. The Workers module only serializes it. It is written with the inspector
// script's ES5 tokens (no const/let/arrows/template literals: inspector-engine-client inline-script gate); the unit
// names and starting unit come from units-math.ts through ES5 twins checked against it in r6-P02 tests.
export const installMultiUnitCanvas = String.raw`(function (names, first, css, takeLookMark) {
    var frame = document.getElementById("lg-studio-canvas-frame");
    if (!frame)
        return;
    var inspector = window.__LG_INSPECTOR__;
    var region = null;
    var observer;
    var painted = new WeakSet();
    function read(node, path) {
        for (var i = 0; i < path.length; i++) {
            if (node === null || node === undefined) return undefined;
            node = node[path[i]];
        }
        return node;
    }
    function draw() {
        if (!region || !inspector.studio || !inspector.studio.draftSection)
            return;
        var hosts = Array.prototype.filter.call(region.querySelectorAll('[data-component-type="MultiChoiceCardGroup"]'), function (host) { return !painted.has(host); });
        if (!hosts.length)
            return;
        var nodes = [];
        function visit(branch) {
            for (var i = 0; i < branch.length; i++) {
                nodes.push(branch[i]);
                if (branch[i].children)
                    visit(branch[i].children);
            }
        }
        visit(region.drawnParts || inspector.studio.draftSection().content.components);
        var doc = frame.contentDocument;
        var countryMatch = typeof navigator !== "undefined" && navigator.language ? navigator.language.match(/^[a-z]+(?:-[a-z]{4})?-([a-z]{2})\b/i) : null;
        var country = countryMatch ? countryMatch[1] : undefined;
        var fieldUnits = new Map(nodes.map(function (node) { return [node.internal_field, read(node, ["props", "dyn", "choice_units"]) || read(node, ["props", "dyn", "units"])]; }));
        function startingUnit(units, visited) {
            var source = fieldUnits.get(units.follow);
            if (units.follow && source && !visited.has(units.follow)) {
                var a = names(units), b = names(source);
                if (a.a === b.a && a.b === b.b) {
                    visited.add(units.follow);
                    return startingUnit(source, visited);
                }
            }
            return first(units, country);
        }
        hosts.forEach(function (host) {
            var part = nodes.find(function (node) { return node.question_id === host.getAttribute("data-question-id"); });
            var units = read(part, ["props", "dyn", "choice_units"]);
            if (!units || (units.pair === "custom" && !units.custom))
                return;
            painted.add(host);
            if (!doc.getElementById("lg-studio-multi-units-css")) {
                var style = doc.createElement("style");
                style.setAttribute("id", "lg-studio-multi-units-css");
                style.textContent = css;
                doc.head.appendChild(style);
            }
            var captions = names(units);
            var controls = [];
            // Keep the real label in place for Studio's existing double-click-to-edit.
            var labels = [];
            Array.prototype.forEach.call(host.querySelectorAll("[data-lg-choice]"), function (card) {
                var title = card.querySelector(".lg-card-title");
                var alt = units.labels ? units.labels[card.getAttribute("data-lg-choice")] : undefined;
                if (title && alt !== undefined) labels.push({ title: title, alt: alt });
            });
            function show(unit) {
                controls.forEach(function (button) { button.setAttribute("aria-pressed", String(button.getAttribute("data-l2-unit") === unit)); });
                labels.forEach(function (label) {
                    var title = label.title;
                    var other = title.parentNode.querySelector("[data-p02-alt-label]");
                    if (unit === "b" && !other) {
                        var copy = title.cloneNode(false);
                        copy.setAttribute("data-p02-alt-label", "");
                        copy.textContent = label.alt;
                        title.setAttribute("data-p02-base-label", "");
                        title.parentNode.insertBefore(copy, title.nextSibling);
                    }
                    else if (unit === "a" && other) {
                        title.removeAttribute("data-p02-base-label");
                        other.parentNode.removeChild(other);
                    }
                });
            }
            if (units.switch_look !== "hidden") {
                var wrap = doc.createElement("div"), toggle = doc.createElement("span");
                wrap.setAttribute("data-l2-choice-units", "");
                toggle.setAttribute("data-l2-units", units.switch_look === "text_links" ? "text_links" : "");
                wrap.appendChild(toggle);
                ["a", "b"].forEach(function (unit) {
                    var button = doc.createElement("button");
                    button.type = "button";
                    button.setAttribute("data-l2-unit", unit);
                    button.textContent = captions[unit];
                    button.addEventListener("click", function (event) { event.stopPropagation(); show(unit); });
                    if (unit === "b" && units.switch_look === "text_links")
                        toggle.appendChild(doc.createTextNode(" · "));
                    toggle.appendChild(button);
                    controls.push(button);
                });
                var headline = units.switch_place === "under_headline" ? (host.closest("[data-lg-section]") || region).querySelector(".lg-headline") : null;
                if (headline)
                    headline.parentNode.insertBefore(wrap, headline.nextSibling);
                else
                    host.parentNode.insertBefore(wrap, host);
                takeLookMark(host, wrap);
            }
            show(startingUnit(units, new Set()));
        });
    }
    function bind() {
        var next = (frame.contentDocument && frame.contentDocument.getElementById("lg-studio-canvas-render")) || null;
        if (region !== next) {
            if (observer) observer.disconnect();
            region = next;
            if (region && typeof MutationObserver !== "undefined") {
                observer = new MutationObserver(draw);
                observer.observe(region, { childList: true });
            }
        }
        draw();
    }
    frame.addEventListener("load", bind);
    inspector.on("populate", bind);
    bind();
})`;
const canvasUnitCss = `
[data-l2-choice-units]{display:flex;justify-content:center;margin-bottom:var(--lg-space-md,1em)}
[data-l2-units]{display:inline-flex;border-radius:var(--lg-radius-full);background:var(--lg-dyn-ink-wash,var(--lg-dyn-role-surface_wash,var(--lg-primary-wash)))}
[data-l2-unit]{border:0;border-radius:inherit;background:none;color:var(--lg-dyn-ink-on-wash,inherit);font:inherit;padding:.4em .9em;cursor:pointer}
[data-l2-unit][aria-pressed=true]{background:var(--lg-dyn-role-button_primary_bg,var(--lg-role-button_primary_bg,var(--lg-primary)));color:var(--lg-dyn-ink-on-button_primary_bg,var(--lg-dyn-role-button_primary_text,var(--lg-role-button_primary_text,var(--lg-card))))}
[data-l2-units=text_links]{display:inline;white-space:nowrap;border-radius:0;background:none}
[data-l2-units=text_links] [data-l2-unit]{padding:.4em 0;background:none;color:inherit;text-decoration:underline}
[data-l2-units=text_links] [aria-pressed=true]{font-weight:700;color:var(--lg-dyn-role-brand_primary,var(--lg-role-brand_primary,var(--lg-primary,currentColor)))}
[data-p02-base-label]:not([contenteditable=true]),[data-p02-base-label][contenteditable=true]+[data-p02-alt-label]{display:none}
`;

// The multi-select unit and layout controls share their existing groups' drafts. The
// section-owned inspector session invokes collect on a fresh scratch for each edit.
registerInspectorWidget({
  id: "r6-p02", lane: "3",
  owns: ["props.dyn.choice_units", "props.dyn.answer_order", "props.dyn.choice_look",
    "props.dyn.multi_style", "props.selected_marker", "design_overrides.columns", "props.defaultValue", "props.default"],
  source: {
    kind: "script",
    html: () => "",
    script: `
  ${installMultiUnitCanvas}(${unitLabelsEs5}, ${startUnitEs5}, ${JSON.stringify(canvasUnitCss)}, ${takeLookMarkEs5});
  ${sectionContextReaders}
  var unitsPath = 'props.dyn.choice_units';
  var groupPaths = { order: 'props.dyn.answer_order', look: 'props.dyn.choice_look', style: 'props.dyn.multi_style' };
  var namedLooks = {
    'List with tick boxes': 'list_ticks', 'List with circles': 'list_circles', 'Picture on the right': 'picture_right', 'Pills': 'pills'
  };
  var switchLooks = { Hidden: 'hidden', Segmented: 'segmented', 'Text links': 'text_links' };
  var switchPlaces = { 'Above the answers': 'above_answers', 'Under the headline': 'under_headline' };

  function labelFor(map, stored) {
    return Object.keys(map).find(function (option) { return map[option] === stored; });
  }
  function pressed(row) {
    var button = row.querySelector('[data-insp-option][aria-pressed="true"]');
    return button && button.getAttribute('data-insp-option');
  }
  function editLeaf(record, path, leaf, value) {
    var saved = readPath(record, path);
    if ((saved && saved[leaf]) === value) return;
    var group = Object.assign({}, saved);
    if (value === undefined) delete group[leaf];
    else group[leaf] = value;
    writePath(record, path, Object.keys(group).length ? group : undefined);
  }
  function shown(record) {
    var order = readPath(record, groupPaths.order) || {};
    var layout = readPath(record, groupPaths.look) || {};
    var style = readPath(record, groupPaths.style) || {};
    var columns = readPath(record, 'design_overrides.columns');
    var grid = columns === 2 || columns === 3 ? columns + ' per row' : 'Icon cards';
    var marker = readPath(record, 'props.selected_marker');
    return {
      keep: order.keep_special_last !== false,
      look: style.buttons ? 'Buttons' : labelFor(namedLooks, layout.look) || grid,
      marker: style.picked_look === 'outline' ? 'Outline' : marker === 'mark' ? 'Tick mark' : marker === 'wash' ? 'Filled' : 'Funnel default',
      label: layout.label === 'hidden' ? 'Hide' : 'Show above the answers',
      phones: layout.phone_cols === 1 || layout.phone_cols === 2 ? layout.phone_cols + ' per row' : 'Same as above',
      subtitles: style.subtitles === undefined ? (record.choices || []).some(function (choice) { return !!choice.subtitle; }) : style.subtitles
    };
  }
  function setLook(scratch, next) {
    var columns = readPath(scratch, 'design_overrides.columns');
    if (next === '2 per row' || next === '3 per row') {
      writePath(scratch, 'design_overrides.columns', Number(next[0]));
    } else if (next === 'Icon cards' && (columns === 2 || columns === 3)) {
      writePath(scratch, 'design_overrides.columns', undefined);
    }
    editLeaf(scratch, groupPaths.style, 'buttons', next === 'Buttons' ? true : undefined);
    editLeaf(scratch, groupPaths.look, 'look', namedLooks[next]);
    if (next !== 'List with circles') editLeaf(scratch, groupPaths.look, 'circle_side', undefined);
  }
  function setMarker(scratch, next) {
    editLeaf(scratch, groupPaths.style, 'picked_look', next === 'Outline' ? 'outline' : undefined);
    writePath(scratch, 'props.selected_marker', next === 'Filled' ? 'wash' : next === 'Tick mark' ? 'mark' : undefined);
  }

  function mountLooks(slot, ctx) {
    // All four covered rows retain their actual catalogue option pictures and labels.
    slot.innerHTML = '<input type="checkbox" role="switch" data-insp-input>';
    var keep = slot.querySelector('input');
    keep.setAttribute('aria-label', slot.closest('[data-insp-control]').querySelector('.form-label').textContent);
    var rows = {};
    ['look', 'marker', 'label', 'subtitles', 'phones'].forEach(function (key) { rows[key] = ctx.covered[ctx.config[key]]; });
    slot.multiLooks = { keep: keep, rows: rows };
  }
  function populateLooks(record, slot) {
    var view = slot.multiLooks;
    var values = view.initial = shown(record);
    view.keep.checked = values.keep;
    ['look', 'marker', 'label', 'phones'].forEach(function (key) { press(view.rows[key], values[key]); });
    view.rows.subtitles.querySelector('input').checked = values.subtitles;
  }
  function collectLooks(scratch, slot) {
    var view = slot.multiLooks, initial = view.initial, rows = view.rows;
    var keep = view.keep.checked, look = pressed(rows.look), marker = pressed(rows.marker), label = pressed(rows.label);
    var phones = pressed(rows.phones);
    var subtitles = rows.subtitles.querySelector('input').checked;
    if (keep !== initial.keep) editLeaf(scratch, groupPaths.order, 'keep_special_last', keep);
    if (look && look !== initial.look) setLook(scratch, look);
    if (marker && marker !== initial.marker) setMarker(scratch, marker);
    if (label && label !== initial.label) editLeaf(scratch, groupPaths.look, 'label', label === 'Hide' ? 'hidden' : undefined);
    if (phones && phones !== initial.phones) editLeaf(scratch, groupPaths.look, 'phone_cols', phones === 'Same as above' ? undefined : Number(phones[0]));
    if (subtitles !== initial.subtitles) editLeaf(scratch, groupPaths.style, 'subtitles', subtitles);
  }

  function placeUnitRow(panel, row, name) {
    var block = panel.querySelector('[data-l2="units-' + name + '"]');
    var drawing = row.querySelector('[data-insp-input],.lg-insp-chips,[data-insp-widget-slot]');
    if (drawing) drawing.parentNode.removeChild(drawing);
    var title = block.querySelector('legend');
    if (title) block.removeChild(title);
    Array.from(block.children).forEach(function (child) { row.appendChild(child); });
    block.appendChild(row);
    if (name === 'countries') {
      var add = document.createElement('button');
      add.type = 'button'; add.textContent = '+ Add a country';
      add.setAttribute('data-p02-add-country', ''); add.className = 'btn btn-sm btn-outline';
      row.appendChild(add);
      var choices = Array.from(row.querySelectorAll('[data-l2="units-country"]'));
      function showCountries(open) {
        add.setAttribute('aria-expanded', String(open));
        choices.forEach(function (choice) { choice.parentNode.hidden = !open && !choice.checked; });
        add.disabled = choices.every(function (choice) { return choice.checked; });
      }
      add.addEventListener('click', function (event) {
        event.stopPropagation();
        var open = add.getAttribute('aria-expanded') !== 'true';
        showCountries(open);
        var first = choices.find(function (choice) { return !choice.checked; });
        if (open && first) first.focus();
      });
      choices.forEach(function (choice) {
        choice.addEventListener('change', function () { showCountries(false); });
      });
      row.p02ShowCountries = showCountries;
    }
    if (name === 'follow-row') {
      var select = row.querySelector('select');
      select.querySelector('option').textContent = 'Nothing';
      select.setAttribute('aria-label', 'Follow the unit picked on');
      var caption = select.parentNode;
      caption.textContent = '';
      caption.appendChild(select);
    }
    if (name === 'start-row') {
      var bar = document.createElement('div');
      bar.setAttribute('role','radiogroup');
      bar.setAttribute('aria-label','Start in');
      row.appendChild(bar);
      Array.from(row.querySelectorAll('[data-l2="units-start"]')).forEach(function (input) {
        bar.appendChild(input.parentNode);
        var caption = input.parentNode;
        var label = { a: 'First unit', b: 'Second unit', country: 'By country' }[input.value];
        caption.textContent = '';
        caption.appendChild(input);
        caption.appendChild(document.createTextNode(' ' + label));
      });
    }
  }
  function mountUnits(slot, ctx) {
    slot.innerHTML = ${JSON.stringify('<template data-insp-units="choice_units" data-types="MultiChoiceCardGroup"><div>' + multiUnits.html() + '</div></template>')};
    widgets.units.mount(slot, ctx);
    var panel = slot.unitsEditors[0].panel;
    Object.keys(ctx.config.unitRows).forEach(function (id) { placeUnitRow(panel, ctx.covered[id], ctx.config.unitRows[id]); });
    var settings = panel.querySelector('[data-l2="units-settings"]');
    var look = ctx.covered[ctx.config.switchLook], place = ctx.covered[ctx.config.switchPlace];
    settings.appendChild(look);
    settings.appendChild(place);
    slot.multiUnits = { look: look, place: place };
  }
  function followSectionFunnels(slot, ctx) {
    if (typeof fetch !== 'function' || ctx.quoteId || (window.location && new URLSearchParams(window.location.search).has('quote_id'))) return;
    // On the library route the frame's selected preview funnel may be unrelated.
    // Supersede the base widget's lookup while retaining its pair filtering and saved-value handling.
    var request = slot.l2FollowRequest = {};
    slot.l2FollowItems = [];
    var row = slot.querySelector('[data-l2="units-follow-row"]');
    function notice(message) {
      if (!row) return;
      var note = row.querySelector('[data-l2="units-follow-error"]');
      if (!note && message) {
        note = document.createElement('p');
        note.setAttribute('data-l2', 'units-follow-error'); note.setAttribute('role', 'alert');
        row.appendChild(note);
      }
      if (note) { note.textContent = message; note.hidden = !message; }
    }
    // The section's funnels are read when the person reaches the Follow row (focus, press or pointer), never on open.
    if (!row) return;
    var started = false;
    function start() {
      if (started || slot.l2FollowRequest !== request) return;
      started = true;
      ['focusin', 'pointerdown', 'mouseover'].forEach(function (type) { row.removeEventListener(type, start); });
      load();
    }
    ['focusin', 'pointerdown', 'mouseover'].forEach(function (type) { row.addEventListener(type, start); });
    function load() {
    readFunnels(slot, ctx, function (id) { return 'dyn/variables?quote_id=' + id; }).then(function (result) {
      if (slot.l2FollowRequest !== request) return;
      var items = new Map();
      result.replies.forEach(function (reply) {
        (reply.groups || []).forEach(function (group) {
          (group.items || []).forEach(function (item) {
            if (typeof item.id === 'string' && item.id.startsWith('ready:unitlabel_') && !items.has(item.id)) items.set(item.id, item);
          });
        });
      });
      slot.l2FollowItems = Array.from(items.values());
      slot.unitsEditor.group.collect(slot.unitsDraft, slot);
      notice(result.incomplete ? 'Some funnels could not be read.' : '');
    }).catch(function () {
      if (slot.l2FollowRequest === request) notice('Could not load the questions from the funnels using this section.');
    });
    }
  }
  function populateUnits(record, slot, ctx) {
    widgets.units.populate(record, slot, ctx);
    followSectionFunnels(slot, ctx);
    var country = slot.querySelector('[data-p02-add-country]');
    if (country) country.closest('[data-insp-control]').p02ShowCountries(false);
    var saved = readPath(record, unitsPath) || {};
    var view = slot.multiUnits;
    view.initialLook = labelFor(switchLooks, saved.switch_look) || 'Segmented';
    view.initialPlace = labelFor(switchPlaces, saved.switch_place) || 'Above the answers';
    press(view.look, view.initialLook);
    press(view.place, view.initialPlace);
  }
  function collectUnits(scratch, slot, ctx) {
    widgets.units.collect(scratch, slot, ctx);
    if (!readPath(scratch, unitsPath)) return;
    var view = slot.multiUnits;
    var look = pressed(view.look), place = pressed(view.place);
    if (look && look !== view.initialLook) editLeaf(scratch, unitsPath, 'switch_look', switchLooks[look]);
    if (place && place !== view.initialPlace) editLeaf(scratch, unitsPath, 'switch_place', switchPlaces[place]);
  }
  function mountDefault(slot, ctx) {
    var select = document.createElement('select');
    select.className = 'form-select';
    var multiple = ctx.controlId.indexOf('part-multi-select/') === 0;
    select.setAttribute('aria-label', multiple ? 'Pre-picked answers' : 'Pre-picked answer');
    if (multiple) select.setAttribute('multiple', '');
    slot.appendChild(select);
    slot.defaultSelect = select;
    select.addEventListener('change', function () {
      slot.defaultChanged = true;
      if (!multiple) return;
      var options = Array.from(select.querySelectorAll('option'));
      var none = options[0], picked = options.slice(1);
      if (none.selected && !slot.defaultNoneSelected) picked.forEach(function (o) { o.selected = false; });
      none.selected = !picked.some(function (o) { return o.selected; });
      slot.defaultNoneSelected = none.selected;
    });
  }
  function populateDefault(record, slot) {
    var select = slot.defaultSelect, multiple = record.type === 'MultiChoiceCardGroup';
    var props = record.props || {};
    var saved = props.defaultValue !== undefined ? props.defaultValue : props.default;
    var list = multiple ? (Array.isArray(saved) ? saved : []) : (typeof saved === 'boolean' ? [saved] : []);
    slot.defaultInitial = list;
    slot.defaultChanged = false;
    select.textContent = '';
    function add(value, label) {
      var option = document.createElement('option');
      option.value = value === undefined ? '' : String(value);
      option.textContent = label;
      option.storedDefaultValue = value;
      select.appendChild(option);
      option.selected = value === undefined ? !list.length : list.includes(value);
    }
    add(undefined, 'None');
    if (multiple) {
      var seen = new Set();
      (record.choices || []).forEach(function (choice) {
        if (seen.has(choice.value)) return;
        seen.add(choice.value);
        add(choice.value, choice.label);
      });
      slot.defaultNoneSelected = !list.length;
      if (slot.closest('[data-builder-studio] [data-insp-entry=part-multi-select]')) {
        // Keep the original select as the only owner of the value and its None rule.
        select.hidden = true;
        var switches = slot.defaultSwitches;
        if (!switches) {
          switches = slot.defaultSwitches = document.createElement('div');
          switches.setAttribute('data-studio-switches', '');
          select.after(switches);
        }
        switches.replaceChildren();
        Array.from(select.options).slice(1).forEach(function (option) {
          var button = document.createElement('button');
          button.type = 'button';
          button.textContent = option.textContent;
          button.setAttribute('role', 'switch');
          button.setAttribute('aria-checked', String(option.selected));
          button.addEventListener('click', function () {
            option.selected = !option.selected;
            button.setAttribute('aria-checked', String(option.selected));
            select.dispatchEvent(new Event('change', { bubbles: true }));
          });
          switches.appendChild(button);
        });
      }
    } else {
      add(true, 'Yes'); add(false, 'No');
      select.value = list.length ? String(list[0]) : '';
    }
  }
  function collectDefault(record, slot) {
    if (!slot.defaultChanged) return;
    var select = slot.defaultSelect, multiple = record.type === 'MultiChoiceCardGroup';
    var picked = multiple ? Array.from(select.querySelectorAll('option')).filter(function (item) {
      return item.selected && item.storedDefaultValue !== undefined;
    }).map(function (item) { return item.storedDefaultValue; }) : select.value === '' ? [] : [select.value === 'true'];
    var original = slot.defaultInitial;
    if (picked.length === original.length && picked.every(function (value) { return original.includes(value); })) return;
    writePath(record, 'props.defaultValue', picked.length ? (multiple ? picked : picked[0]) : undefined);
    writePath(record, 'props.default', undefined);
  }
  window.__LG_INSPECTOR__.widget('r6-p02', {
    mount: function (slot, ctx) {
      if (ctx.config.use === 'default') mountDefault(slot, ctx);
      else if (ctx.config.use === 'units') mountUnits(slot, ctx);
      else mountLooks(slot, ctx);
    },
    populate: function (record, slot, ctx) {
      if (ctx.config.use === 'default') populateDefault(record, slot);
      else if (ctx.config.use === 'units') populateUnits(record, slot, ctx);
      else populateLooks(record, slot);
    },
    collect: function (scratch, slot, ctx) {
      if (ctx.config.use === 'default') collectDefault(scratch, slot);
      else if (ctx.config.use === 'units') collectUnits(scratch, slot, ctx);
      else collectLooks(scratch, slot);
    }
  });`,
  },
});

// The table is a view of the selected part. The section-owned offer cells and the
// read-only Auction links use their own real record owners.
const answersWidget: InspectorWidgetDef = {
  id: "r6-p02-2", lane: "3", owns: [],
  source: {
    kind: "script", html: () => "",
    script: `
  var inspector = window.__LG_INSPECTOR__;
  var entryId = 'part-answers-table';
  var details = entryId + '/content/answer-details-open-a-row/';
  var checked = Object.prototype.hasOwnProperty;
  function element(tag, attrs, text) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) { el.setAttribute(key, attrs[key]); });
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function button(parent, label, fn) {
    var el = element('button', { type: 'button', class: 'btn btn-sm btn-outline', 'aria-label': label }, label);
    parent.appendChild(el);
    el.addEventListener('click', function (event) { event.stopPropagation(); if (!el.disabled) fn(el); });
    return el;
  }
  function chipGroup(slot, labels, pick) {
    var group = element('div', { class: 'studio-segmented lg-insp-chips', role: 'group' });
    slot.appendChild(group);
    var buttons = labels.map(function (label) {
      var btn = button(group, label, function () { pick(label); });
      btn.setAttribute('data-insp-option', label);
      return btn;
    });
    return function (label) {
      buttons.forEach(function (btn) { btn.setAttribute('aria-pressed', String(btn.textContent === label)); });
    };
  }
  function on(el, type, fn) {
    el.addEventListener(type, function (event) { event.stopPropagation(); if (!el.disabled) fn(); });
  }
  function sibling(ctx, suffix) { return ctx.covered[Object.keys(ctx.covered).find(function (id) { return id.endsWith('/' + suffix); })]; }
  function option(select, value, label) {
    var opt = element('option', {}, label);
    opt.value = value;
    select.appendChild(opt);
  }
  function pressed(field, label) {
    Array.from(field.querySelectorAll('[data-insp-option]')).forEach(function (btn) {
      btn.setAttribute('aria-pressed', String(btn.getAttribute('data-insp-option') === label));
    });
  }
  function wireOptions(field, fn) {
    Array.from(field.querySelectorAll('[data-insp-option]')).forEach(function (btn) {
      on(btn, 'click', function () { fn(btn.getAttribute('data-insp-option')); });
    });
  }
  function notify(slot) { inspector.onInput(slot.p02id); }
  function selectedPart() { return inspector.studio && inspector.studio.selected(); }
  function attachedChoice(slot, record) {
    return record && record.choices && record.choices[slot.p02row];
  }
  function editGroup(record, key, value) {
    if (value === undefined) {
      if (record.props && record.props.dyn) {
        delete record.props.dyn[key];
        if (!Object.keys(record.props.dyn).length) delete record.props.dyn;
      }
    } else {
      record.props = record.props || {};
      record.props.dyn = record.props.dyn || {};
      record.props.dyn[key] = value;
    }
  }
  function dyn(record) { return record.props && record.props.dyn || {}; }
  function valueMap(source) { return Object.assign(Object.create(null), source || {}); }
  function visibility(group, show) { group.hidden = !show; }
  function selectedFields(slot, ctx, show) {
    slot.closest('[data-insp-control]').hidden = !show;
    Object.keys(ctx.covered).forEach(function (id) { visibility(ctx.covered[id], show); });
  }

  function styleControls(slot, ctx) {
    var colour = sibling(ctx, 'colour'), textColour = sibling(ctx, 'text-colour'), text = sibling(ctx, 'text');
    var align = sibling(ctx, 'text-alignment'), marker = sibling(ctx, 'picked-look'), reset = sibling(ctx, 'btns-7');
    var sizes = { Small: 's', Medium: 'm', Large: 'l' };
    var axes = { emphasis: [text, { Regular: 'normal', Bold: 'strong' }, 'Regular'],
      align: [align, { 'Same as the part': undefined, Left: 'left', Centre: 'center', Right: 'right' }, 'Same as the part'],
      selected_marker: [marker, { 'Same as the part': undefined, Filled: 'wash', 'Tick mark': 'mark' }, 'Same as the part'] };
    var patch, original, cleared;
    function altered(key, value) {
      // Medium and Regular are the drawn defaults for absent per-answer axes.
      if ((cleared || !checked.call(original, key)) && (key === 'size' && value === 'm' || key === 'emphasis' && value === 'normal')) value = undefined;
      if (!cleared && JSON.stringify(original[key]) === JSON.stringify(value)) delete patch[key];
      else patch[key] = value;
      paint(); notify(slot);
    }
    var chooseSize = chipGroup(slot, ['Small','Medium','Large','Custom px'], function (label) {
      if (label === 'Custom px') {
        px.hidden = false; chooseSize(label); px.focus(); return;
      }
      altered('size', sizes[label]);
    });
    var px = element('input', { type: 'number', min: '4', max: '600', step: '4', 'aria-label': 'Custom px', class: 'form-input' });
    slot.appendChild(px);
    on(px, 'input', function () {
      var n = Number(px.value);
      if (Number.isInteger(n) && n >= 4 && n <= 600 && n % 4 === 0) altered('size', { custom_px: n });
    });
    Object.keys(axes).forEach(function (key) {
      var axis = axes[key]; wireOptions(axis[0], function (label) { altered(key, axis[1][label]); });
    });
    var colours = [[colour,'color_role','color_hex'],[textColour,'text_color_role','text_color_hex']].map(function (axis) {
      var select = axis[0].querySelector('select');
      select.textContent = '';
      option(select, '', 'Same as the part');
      Object.keys(typeof ROLE_VALUES === 'object' ? ROLE_VALUES : {}).forEach(function (role) {
        option(select, role, (typeof ROLE_LABELS !== 'undefined' && ROLE_LABELS[role]) || role.replace(/_/g, ' '));
      });
      on(select, 'change', function () {
        if (select.value.charAt(0) === '#') return;
        patch[axis[2]] = undefined; altered(axis[1], select.value || undefined);
      });
      return { select: select, role: axis[1], hex: axis[2] };
    });
    var resetButton = reset.querySelector('button');
    on(resetButton, 'click', function () { cleared = true; patch = {}; paint(); notify(slot); });
    function merged(base) {
      var result = cleared ? {} : Object.assign({}, base);
      Object.keys(patch).forEach(function (key) {
        if (patch[key] === undefined) delete result[key]; else result[key] = patch[key];
      });
      return result;
    }
    function paint() {
      var value = merged(original), custom = value.size && typeof value.size === 'object';
      chooseSize(custom ? 'Custom px' : Object.keys(sizes).find(function (label) { return sizes[label] === value.size; }) || 'Medium');
      px.hidden = !custom; px.value = custom ? String(value.size.custom_px) : '';
      Object.keys(axes).forEach(function (key) {
        var axis = axes[key];
        pressed(axis[0], Object.keys(axis[1]).find(function (label) { return axis[1][label] === value[key]; }) || axis[2]);
      });
      colours.forEach(function (item) {
        var select = item.select, current = value[item.role] || value[item.hex] || '';
        Array.from(select.querySelectorAll('[data-p02-kept]')).forEach(function (opt) { select.removeChild(opt); });
        if (current && !Array.from(select.querySelectorAll('option')).some(function (opt) { return opt.value === current; })) {
          option(select, current, current); select.children[select.children.length - 1].setAttribute('data-p02-kept', '');
        }
        select.value = current;
        var swatch = select.parentNode.querySelector('[data-insp-swatch]');
        if (swatch && swatch.style) swatch.style.background = value[item.hex] || (typeof ROLE_VALUES === 'object' && ROLE_VALUES[current]) || '';
      });
    }
    slot.fill = function (record, choice) { original = choice && choice.style || {}; cleared = false; patch = {}; paint(); };
    slot.apply = function (record) {
      var choice = attachedChoice(slot, record);
      if (!choice || !cleared && !Object.keys(patch).length) return;
      var next = merged(choice.style);
      if (Object.keys(next).length) choice.style = next; else delete choice.style;
    };
  }

  function dateControls(slot, ctx) {
    var count = sibling(ctx, 'how-many'), amount = count.querySelector('input');
    amount.min = '0'; amount.max = '120'; amount.step = '1';
    var labels = { 'Days ago': 'days', 'Months ago': 'months', 'Years ago': 'years' };
    var saved, unit, number, mixedOffers;
    function current() {
      if (unit === null) return;
      var calc = saved ? Object.assign({}, saved) : undefined;
      if (unit !== undefined || number !== undefined || mixedOffers !== undefined) {
        calc = calc || { kind: 'date_ago', amount: 40, unit: 'years' };
        if (unit !== undefined) calc.unit = unit;
        if (number !== undefined) calc.amount = number;
        if (mixedOffers !== undefined) { calc.mixed = true; calc.date_offer_ids = mixedOffers.slice(); }
      }
      return calc;
    }
    var setDate = chipGroup(slot, ['None','Days ago','Months ago','Years ago'], function (label) {
      unit = labels[label] || null; paint(); notify(slot); refreshOfferRows(slot);
    });
    on(amount, 'input', function () {
      var next = Number(amount.value);
      if (!amount.value || !Number.isInteger(next) || next < 0 || next > 120) return;
      number = next; notify(slot);
    });
    function paint() {
      var calc = current();
      setDate(calc ? Object.keys(labels).find(function (key) { return labels[key] === calc.unit; }) : 'None');
      count.hidden = !calc; amount.value = calc ? String(calc.amount) : '';
    }
    slot.date = current;
    slot.setDateOffers = function (ids) { mixedOffers = ids; notify(slot); };
    slot.fill = function (record, choice) {
      saved = choice && choice.value_calc; unit = number = mixedOffers = undefined; paint(); refreshOfferRows(slot);
    };
    slot.apply = function (record) {
      var choice = attachedChoice(slot, record);
      if (!choice || unit === undefined && number === undefined && mixedOffers === undefined) return;
      if (unit === null) { delete choice.value_calc; return; }
      var next = Object.assign({}, choice.value_calc || { kind: 'date_ago', amount: 40, unit: 'years' });
      if (unit !== undefined) next.unit = unit;
      if (number !== undefined) next.amount = number;
      if (mixedOffers !== undefined) { next.mixed = true; next.date_offer_ids = mixedOffers.slice(); }
      choice.value_calc = next;
    };
  }

  function exclusiveControl(slot) {
    var input = element('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Clears the other answers (multi-select)' });
    slot.appendChild(input);
    var edited;
    on(input, 'change', function () { edited = input.checked; notify(slot); });
    slot.fill = function (record, choice) {
      edited = undefined;
      input.checked = !!choice && ((dyn(record).only_this || {}).values || []).includes(String(choice.value));
    };
    slot.apply = function (record) {
      var choice = attachedChoice(slot, record);
      if (!choice || edited === undefined) return;
      var previous = dyn(record).only_this || {}, key = String(choice.value), values = (previous.values || []).slice();
      if (values.includes(key) === edited) return;
      if (edited) values.push(key); else values = values.filter(function (v) { return v !== key; });
      editGroup(record, 'only_this', values.length ? Object.assign({}, previous, { values: values }) : undefined);
    };
  }
  // A required native card picture keeps its key and accessible name when hidden.
  // The analytics ID and occurrence distinguish older rows sharing a saved value.
  function mediaRow(record, at) {
    var choice = record.choices[at], value = String(choice.value), analytics = choice.analytics_id, occurrence = 0;
    for (var i = 0; i < at; i++) {
      if (String(record.choices[i].value) === value && record.choices[i].analytics_id === analytics) occurrence++;
    }
    return { value: value, analytics_id: analytics, occurrence: occurrence };
  }
  function sameMediaRow(a, b) {
    return a.value === b.value && a.analytics_id === b.analytics_id && a.occurrence === b.occurrence;
  }
  function mediaControls(slot, ctx) {
    var actions = sibling(ctx, 'btns-6'), realActions = Array.from(actions.querySelectorAll('button'));
    var chooser = element('div', { class: 'form-group', 'data-p02-media-picker': '' });
    var status = element('span', { role: 'status', class: 'form-help' });
    slot.appendChild(status); slot.appendChild(chooser);
    var stored, record, selected, edit, version = 0;
    function openPicture(action) {
      var dialog = document.getElementById('lg-media-picker');
      if (!dialog || !inspector.studio || !inspector.studio.openMediaPicker) return;
      var stamp = version;
      var input = element('input', { type: 'hidden' });
      inspector.studio.openMediaPicker({ input: input, onpick: function () {
        if (version === stamp && slot.closest('[data-insp-entry]') === panel && input.value) {
          var previous = edit || stored;
          commit({ kind: 'picture', media: input.value, alt: previous && previous.alt || selected.image_alt || selected.label });
        }
      } });
      if (action === 'Create with AI' || action === 'AI image') return;
      var trigger = dialog.querySelector(action === 'Upload' ? '[data-ai-upload]' : '[data-picture-library]');
      var tab = trigger && trigger.closest('[role="tabpanel"]');
      if (tab) document.getElementById(tab.getAttribute('aria-labelledby')).click();
      if (action === 'Upload' && typeof dialog.chooseLibraryFiles === 'function') dialog.chooseLibraryFiles(true);
      else if (trigger) trigger.click();
    }
    function actionsFor(kind) {
      realActions.forEach(function (btn) {
        var name = btn.textContent.trim();
        btn.hidden = kind === 'Picture' ? /^Choose (icon|emoji)$/.test(name) :
          kind === 'None' || name !== 'Choose ' + kind.toLowerCase();
      });
    }
    function choose(kind) {
      actionsFor(kind);
      chooser.textContent = '';
      if (kind === 'None') { commit({ kind: 'none' }); return; }
      if (kind === 'Picture') { openPicture('Library'); return; }
      var select = element('select', { class: 'form-select', 'aria-label': kind === 'Emoji' ? 'Choose emoji' : 'Choose icon' });
      chooser.appendChild(select);
      option(select, '', kind === 'Emoji' ? 'Choose emoji' : 'Choose icon');
      if (kind === 'Icon') {
        (typeof CHOICE_ICON_OPTIONS === 'undefined' ? [] : CHOICE_ICON_OPTIONS).concat(${jsonForScriptTag(SIGNAL_ICONS)}).forEach(function (icon) {
          if (icon.value !== 'none') option(select, icon.value, icon.label);
        });
      } else {
        (typeof CHOICE_EMOJI_PALETTE === 'undefined' ? [] : CHOICE_EMOJI_PALETTE).forEach(function (glyph) { option(select, glyph, glyph); });
      }
      var key = kind === 'Icon' ? 'icon' : 'emoji';
      select.value = (edit || stored).kind === key ? (edit || stored)[key] : '';
      on(select, 'change', function () {
        if (!select.value) return;
        var item = { kind: key }; item[key] = select.value; commit(item);
      });
      select.focus();
    }
    var pressKind = chipGroup(slot, ['None','Emoji','Icon','Picture'], choose);
    function nativeItem(node, choice) {
      if (node.type !== 'ImageCardAnswerGrid' && node.type !== 'IconCardAnswerGrid' && !(node.type === 'ButtonAnswerGroup' && dyn(node).answer_media)) return { kind: 'none' };
      if (node.type === 'ImageCardAnswerGrid' && choice.imageMediaId && choice.imageMediaId !== '__pending__') {
        return { kind: 'picture', media: choice.imageMediaId, alt: choice.image_alt };
      }
      if (choice.emoji) return { kind: 'emoji', emoji: choice.emoji };
      if (choice.icon && choice.icon !== 'none') {
        var known = (typeof CHOICE_ICON_OPTIONS === 'undefined' ? [] : CHOICE_ICON_OPTIONS).concat(${jsonForScriptTag(SIGNAL_ICONS)}).some(function (icon) { return icon.value === choice.icon; });
        return known ? { kind: 'icon', icon: choice.icon } : { kind: 'emoji', emoji: choice.icon };
      }
      return { kind: 'none' };
    }
    realActions.forEach(function (btn) {
      on(btn, 'click', function () {
        var action = btn.textContent.trim();
        if (action === 'Choose emoji') choose('Emoji');
        else if (action === 'Choose icon') choose('Icon');
        else openPicture(action);
      });
    });
    function display(item) {
      actionsFor({ none:'None', emoji:'Emoji', icon:'Icon', picture:'Picture' }[item.kind] || 'None');
      pressKind({ none: 'None', emoji: 'Emoji', icon: 'Icon', picture: 'Picture' }[item.kind]);
      status.textContent = item.emoji || item.icon || item.alt || '';
    }
    function commit(item) {
      chooser.textContent = '';
      if (JSON.stringify(item) === JSON.stringify(edit || stored)) return;
      edit = JSON.stringify(item) === JSON.stringify(stored) ? undefined : item;
      display(item); notify(slot);
    }
    slot.fill = function (node, choice) {
      version++; record = node; selected = choice; edit = undefined; chooser.textContent = '';
      if (!choice) return;
      var options = dyn(node), identity = mediaRow(node, slot.p02row);
      var override = (options.hidden_answer_media && options.hidden_answer_media.rows || []).find(function (r) { return sameMediaRow(r, identity); });
      var items = options.answer_media && options.answer_media.items;
      stored = override ? override.item || { kind: 'none' } : items && checked.call(items, String(choice.value)) ? items[String(choice.value)] : nativeItem(node, choice);
      display(stored);
    };
    slot.apply = function (node) {
      var choice = attachedChoice(slot, node);
      if (!edit || !choice) return;
      var k = String(choice.value), options = dyn(node), identity = mediaRow(node, slot.p02row);
      var grid = node.type === 'ImageCardAnswerGrid' || node.type === 'IconCardAnswerGrid';
      var group = Object.assign({}, options.answer_media), items = valueMap(group.items);
      var duplicate = node.choices.some(function (other, i) { return i !== slot.p02row && String(other.value) === k; });
      var nativePicture = node.type === 'ImageCardAnswerGrid' && edit.kind === 'picture';
      var nativeGlyph = node.type === 'IconCardAnswerGrid' && (edit.kind === 'icon' || edit.kind === 'emoji');
      var sharedItem = duplicate && checked.call(items, k);
      var hideOne = edit.kind === 'none' && (grid || sharedItem);
      var replaceOne = edit.kind !== 'none' && duplicate && (sharedItem || !nativePicture && !nativeGlyph);
      var rows = (options.hidden_answer_media && options.hidden_answer_media.rows || [])
        .filter(function (r) { return !sameMediaRow(r, identity); });
      if (hideOne || replaceOne) rows.push(replaceOne ? Object.assign(identity, { item: edit }) : identity);
      if (rows.length || options.hidden_answer_media) editGroup(node, 'hidden_answer_media', rows.length ? { rows: rows } : undefined);
      if (hideOne || replaceOne) return;
      if (nativePicture) {
        choice.imageMediaId = edit.media; choice.image_alt = choice.image_alt || edit.alt;
      } else if (nativeGlyph) {
        choice.icon = edit.icon || edit.emoji; delete choice.emoji;
      }
      if (edit.kind === 'none' && node.type === 'ButtonAnswerGroup' && options.answer_media) {
        delete choice.emoji; delete choice.icon;
      }
      if (nativePicture || nativeGlyph || edit.kind === 'none') {
        if (!checked.call(items, k)) return;
        delete items[k];
      } else {
        group.place = group.place || 'left'; group.size = group.size || 'm';
        items[k] = Object.assign({}, edit);
      }
      if (Object.keys(items).length) group.items = items; else delete group.items;
      var keep = Object.keys(group).length && (grid || !!group.items ||
        node.type === 'ButtonAnswerGroup' && node.choices.some(function (c) { return c.icon || c.emoji; }));
      editGroup(node, 'answer_media', keep ? group : undefined);
    };
  }

${sectionContextReaders}
${savedDestinationScript}
  function destinationControl(slot, ctx) {
    var select = element('select', { class: 'form-select', 'data-entry-list': '', 'aria-label': 'Next screen after this answer' });
    var status = element('span', { role: 'status', class: 'form-help' });
    slot.appendChild(select); slot.appendChild(status);
    var pick, revision = 0;
    on(select, 'change', function () { pick = select.value; notify(slot); });
    slot.fill = function (record, choice) {
      pick = undefined;
      var ticket = ++revision;
      if (!choice) return;
      var any = record.type === 'MultiChoiceCardGroup', key = any ? '*' : String(choice.value);
      var after = dyn(record).after_answer || {}, targets = after.go_to || {};
      var inherited = !any && checked.call(targets, '*') ? targets['*'] : '';
      var saved = checked.call(targets, key) ? targets[key] : inherited;
      function paint(screens, loaded) {
        select.textContent = '';
        var inheritedScreen = screens.get(inherited);
        option(select, '', inherited ? 'Use the shared destination · ' + (inheritedScreen && (inheritedScreen.name || inheritedScreen.headline) || inherited) : 'Next screen');
        screens.forEach(function (screen, id) { option(select, id, screen.name || screen.headline || id); });
        if (saved && !screens.has(saved)) {
          option(select, saved, 'Saved screen · ' + saved);
          if (loaded) readSavedDestination(select.lastChild, 'screen');
        }
        select.value = pick !== undefined ? pick : saved;
      }
      paint(new Map());
      status.textContent = any ? 'Applies after any selection.' : '';
      readFunnels(slot, ctx, function (id) { return 'dyn/screens?quote_id=' + id; }).then(function (result) {
        if (ticket !== revision) return;
        var screens = new Map();
        result.replies.forEach(function (reply) {
          if (!Array.isArray(reply.screens)) throw new Error('Could not read screens.');
          reply.screens.forEach(function (screen) { if (!screen.popup && screen.id) screens.set(screen.id, screen); });
        });
        paint(screens, true);
        if (result.incomplete) status.textContent = 'Some funnels could not be read.';
      }).catch(function () { if (ticket === revision) status.textContent = 'Could not load the screens. Reopen the table to try again.'; });
    };
    slot.apply = function (node) {
      var choice = attachedChoice(slot, node);
      if (!choice || pick === undefined) return;
      var key = node.type === 'MultiChoiceCardGroup' ? '*' : String(choice.value), before = dyn(node).after_answer || {};
      var after = Object.assign({}, before), targets = valueMap(after.go_to);
      if (pick && (key === '*' || pick !== targets['*'] || checked.call(targets, key) && targets[key] === pick)) { targets[key] = pick; after.then = 'go_to'; after.go_to = targets; }
      else {
        if (!checked.call(targets, key)) return;
        delete targets[key]; if (Object.keys(targets).length) after.go_to = targets; else delete after.go_to;
      }
      editGroup(node, 'after_answer', after);
    };
  }
  function routingControl(slot, ctx) {
    // A type-restricted widget never mounts on an unsupported question. Its
    // delegated catalogue rows still follow the visibility of the anchor.
    var table = slot.closest('[data-insp-entry]');
    var delegated = ['this-answer-s-own-style/size', 'picture-or-icon', 'date-rule'].map(function (suffix) {
      var id = details + suffix;
      return { anchor: table.querySelector('[data-insp-control="' + id + '"]'),
        rows: Array.from(table.querySelectorAll('[data-insp-covered-by="' + id + '"]')) };
    });
    inspector.on('populate', function () {
      if (table.hidden) return;
      delegated.forEach(function (group) {
        if (group.anchor && group.anchor.hidden) group.rows.forEach(function (field) { field.hidden = true; });
      });
    });
    var list = element('ul'), note = element('p', { role: 'status', class: 'form-help' });
    slot.appendChild(list); slot.appendChild(note); var revision = 0;
    slot.fill = function (record) {
      var ticket = ++revision;
      list.textContent = ''; note.textContent = 'Loading auction rules…';
      var choices = record.choices || [];
      readFunnels(slot, ctx, function (id) { return 'dyn/l8/quotes/' + id + '/answer-buckets'; }).then(function (result) {
        if (ticket !== revision) return;
        var links = new Map(), incomplete = result.incomplete;
        result.replies.forEach(function (reply) {
          if (!Array.isArray(reply.fields)) throw new Error('Could not read routing rules.');
          incomplete = incomplete || !!(reply.skipped && reply.skipped.length);
          reply.fields.forEach(function (field) {
            if (field.field !== record.internal_field) return;
            var values = new Set(field.values.map(String));
            choices.forEach(function (choice, index) {
              if (!values.has(String(choice.value))) return;
              field.buckets.forEach(function (bucket) {
                if (typeof bucket.href === 'string' && bucket.href.indexOf('/admin/leadgen/auction/') === 0) {
                  links.set(index + ':' + bucket.bucket_public_id, { choice: choice, bucket: bucket });
                }
              });
            });
          });
        });
        links.forEach(function (item) {
          var bucket = item.bucket, choice = item.choice;
          var row = element('li'), link = element('a', { href: bucket.href }, 'Open in the Auction ›');
          row.textContent = (choice.label || String(choice.value)) + ' · ' + bucket.auction_name + ' · ' + bucket.bucket_name + ' ';
          row.appendChild(link); list.appendChild(row);
        });
        note.textContent = incomplete ? 'Some auction rules could not be read.' : links.size ? '' :
          result.replies.length ? 'No auction buckets read these saved answers.' : 'This section is not used by a funnel yet.';
      }).catch(function () { if (ticket === revision) note.textContent = 'Could not load the auction rules. Reopen the table to try again.'; });
    };
  }

  function otherSlot(slot, suffix) {
    var entry = slot.closest('[data-insp-entry]');
    return entry.querySelector('[data-insp-control="' + details + suffix + '"] [data-insp-widget-slot]');
  }
  function refreshOfferRows(slot) {
    var offers = otherSlot(slot, 'value-sent-to-each-offer');
    if (offers && offers.paintOffers) offers.paintOffers();
  }
  function offerControls(slot) {
    var body = element('table'), header = element('thead'), titles = element('tr'), list = element('tbody');
    ['Offer','Sends','Value'].forEach(function (label) { titles.appendChild(element('th', { scope: 'col' }, label)); });
    header.appendChild(titles); body.appendChild(header); body.appendChild(list); slot.appendChild(body);
    var status = element('p', { class: 'form-help' }); slot.appendChild(status);
    button(slot, '+ Value for another offer', function () {
      var drawer = document.querySelector('[data-studio-open-mapping-drawer]');
      if (drawer) drawer.click();
    });
    var edits, owner, node, choice;
    function forField(edge) {
      return edge && edge.internal_field === node.internal_field && (!edge.question_id || edge.question_id === node.question_id);
    }
    function identity(edge) { return JSON.stringify([edge.offer_id, edge.question_id, edge.offer_payload_field_path]); }
    function build() {
      list.textContent = '';
      if (!owner || !choice) return;
      var edges = (owner.answer_maps || []).filter(forField);
      var offers = Array.from(new Set(edges.map(function (edge) { return edge.offer_id; })));
      var date = otherSlot(slot, 'date-rule'), calc = date && date.date && date.p02row === slot.p02row ? date.date() : choice.value_calc;
      var section = inspector.studio && inspector.studio.state && inspector.studio.state();
      var names = owner.offer_values || section && section.offer_values || [];
      edges.forEach(function (edge) {
        var name = names.find(function (item) { return item.offer_id === edge.offer_id; });
        var caption = name && name.offer_name || (typeof offerNameFor === 'function' ? offerNameFor(edge.offer_id) : 'Offer ' + edge.offer_id);
        if (edges.filter(function (e) { return e.offer_id === edge.offer_id; }).length > 1) caption += ' · ' + edge.offer_payload_field_path;
        var row = element('tr'), sends = element('td'), value = element('td');
        row.appendChild(element('th', { scope: 'row' }, caption)); row.appendChild(sends); row.appendChild(value); list.appendChild(row);
        var target = identity(edge), key = String(choice.value);
        var isDate = calc && (!calc.mixed || (calc.date_offer_ids || []).includes(edge.offer_id));
        if (calc && date && date.setDateOffers) {
          var type = element('select', { class: 'form-select', 'aria-label': 'Value type for ' + caption });
          option(type, 'fixed', 'A fixed value'); option(type, 'date', 'The date from the date rule');
          type.value = isDate ? 'date' : 'fixed'; sends.appendChild(type);
          on(type, 'change', function () {
            var current = date.date(), ids = current.mixed ? current.date_offer_ids.slice() : offers.slice();
            ids = ids.filter(function (id) { return id !== edge.offer_id; });
            if (type.value === 'date') ids.push(edge.offer_id);
            date.setDateOffers(ids); build();
          });
        } else sends.textContent = isDate ? 'The date from the date rule' : 'A fixed value';
        if (isDate) { value.textContent = '—'; return; }
        var input = element('input', { type: 'text', class: 'form-input', 'aria-label': 'Value for ' + caption,
          placeholder: key, 'data-p02-offer-value': String(edge.offer_id) });
        var mapping = edge.output_value_map;
        input.value = edits.has(target) ? edits.get(target) : mapping && checked.call(mapping, key) ? String(mapping[key]) : '';
        on(input, 'input', function () { edits.set(target, input.value); notify(slot); });
        value.appendChild(input);
      });
      status.textContent = edges.length ? '' : 'Map this answer to an offer to set the value it receives.';
    }
    slot.paintOffers = build;
    slot.fill = function (record) { owner = record; node = selectedPart(); choice = attachedChoice(slot, node); edits = new Map(); build(); };
    slot.apply = function (record) {
      if (!node || !choice || !edits || !edits.size) return;
      var key = String(choice.value), literals = new Map();
      var other = node.props && node.props.other;
      node.choices.concat(other && other.enabled && Array.isArray(other.choices) ? other.choices : []).forEach(function (item) {
        if (item && item.value != null) literals.set(String(item.value), item.value);
      });
      (record.answer_maps || []).filter(forField).forEach(function (edge) {
        var id = identity(edge);
        if (!edits.has(id)) return;
        var text = edits.get(id), map = valueMap(edge.output_value_map);
        if (!edge.output_value_map && !text) return;
        // An incomplete value list intentionally omits answers from the payload.
        // Only the first edit to an absent list seeds the other literal values.
        if (!edge.output_value_map) literals.forEach(function (value, name) { map[name] = value; });
        map[key] = text === '' ? choice.value : text;
        var identityList = Object.keys(map).length === literals.size && Array.from(literals).every(function (entry) {
          return checked.call(map, entry[0]) && map[entry[0]] === entry[1];
        });
        edge.output_value_map = identityList ? null : map;
      });
    };
  }

  function wireRows(slot) {
    var entry = slot.closest('[data-insp-entry]');
    if (entry.p02SelectRows) return;
    entry.p02SelectRows = true;
    function selectRow(event) {
      var row = event.target.closest('[data-choice-row]');
      if (!row || !row.closest('[data-inspector-choices]')) return;
      var rows = entry.querySelectorAll('[data-inspector-choices] [data-choice-row]');
      var index = Array.prototype.indexOf.call(rows, row), node = selectedPart();
      if (!node || index < 0 || index === activeRow || !node.choices || !node.choices[index]) return;
      selectedChoiceIndex = index; selectedChoiceValue = String(node.choices[index].value);
      inspector.populate(entryId, node, { owner: 'part', row: index, answerDetails: true });
    }
    entry.addEventListener('click', selectRow);
    entry.addEventListener('focusin', selectRow);
  }
${PRUNE_DELETED_ANSWER}
  function rowTools(slot) {
    wireRows(slot);
    var action, index, controls = {};
    function run(label) {
      var node = selectedPart();
      if (!node || !node.choices || !node.choices[index]) return;
      var next = label === 'Duplicate' || label === 'Move down' ? index + 1 : label === 'Move up' ? index - 1 :
        Math.min(index, node.choices.length - 2);
      if (next < 0) return;
      action = label; notify(slot);
      // Commit the structural edit before addressing another row, including
      // when removing the first row leaves the new selection at index zero.
      inspector.populate(entryId, node, { owner: 'part' });
      selectedChoiceIndex = next; selectedChoiceValue = String(node.choices[next].value);
      inspector.populate(entryId, node, { owner: 'part', row: next });
    }
    ['Duplicate','Move up','Move down','Remove'].forEach(function (label) { controls[label] = button(slot, label, function () { run(label); }); });
    slot.fill = function (record, choice) {
      action = undefined; index = slot.p02row;
      controls.Duplicate.disabled = !choice;
      if (slot.closest('[data-builder-studio]')) {
        controls['Move up'].hidden = controls['Move down'].hidden = controls.Remove.hidden = true;
      }
      controls['Move up'].disabled = !choice || !index;
      controls['Move down'].disabled = !choice || index >= record.choices.length - 1;
      controls.Remove.disabled = !choice || record.choices.length < 2;
    };
    slot.apply = function (record) {
      if (!action || !record.choices || !record.choices[index]) return;
      var rows = record.choices, choice = rows[index];
      var hidden = dyn(record).hidden_answer_media, overrides;
      if (hidden) {
        overrides = new Map();
        rows.forEach(function (item, i) {
          var identity = mediaRow(record, i), stored = hidden.rows.find(function (r) { return sameMediaRow(r, identity); });
          if (stored) overrides.set(item, stored.item);
        });
      }
      if (action === 'Duplicate') {
        var duplicate = JSON.parse(JSON.stringify(choice)), base = String(choice.value || 'option') + '_copy', serial = 2, value = base;
        while (rows.some(function (item) { return String(item.value) === value; })) value = base + serial++;
        duplicate.value = value;
        if (duplicate.analytics_id !== undefined) duplicate.analytics_id = value;
        rows.splice(index + 1, 0, duplicate);
        if (overrides && overrides.has(choice)) overrides.set(duplicate, overrides.get(choice));
      } else if (action === 'Remove') { rows.splice(index, 1); pruneDeletedAnswer(record, choice); }
      else { rows.splice(index, 1); rows.splice(index + (action === 'Move up' ? -1 : 1), 0, choice); }
      if (overrides) {
        var identities = rows.flatMap(function (item, i) {
          if (!overrides.has(item)) return [];
          var identity = mediaRow(record, i), art = overrides.get(item);
          return [art ? Object.assign(identity, { item: art }) : identity];
        });
        editGroup(record, 'hidden_answer_media', identities.length ? { rows: identities } : undefined);
      }
    };
  }
  function overlayControl(slot) {
    var input = element('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Show which offer each answer reaches (editor only)' });
    var toolbar = document.querySelector('[data-studio-overlay-toggle]');
    slot.appendChild(input);
    var key = 'lg-inspector-answer-offer-overlay', frame = document.getElementById('lg-studio-canvas-frame');
    var region, observer;
    function paintAnswers() {
      if (!region) return;
      var enabled = input.checked;
      region.querySelectorAll('[data-lg-choice]').forEach(function (answer) {
        var nativeOption = answer.tagName === 'OPTION', chip = answer.querySelector('[data-p02-answer-offers]');
        var value = answer.getAttribute('data-lg-choice'), host = answer.closest('[data-question-id]');
        if (!host) return;
        var ref = typeof findRef === 'function' && findRef(host.getAttribute('data-question-id'));
        var choice = ref && (ref.node.choices || []).find(function (row) { return String(row.value) === value; });
        var label = '';
        if (enabled && choice) {
          var offers = providerChipRows(ref.node.internal_field, value).filter(function (offer) {
            var calc = choice.value_calc;
            return calc && (!calc.mixed || (calc.date_offer_ids || []).includes(offer.offer_id)) ||
              offer.state !== 'missing' && (!offer.unsendable || offer.unsendable.indexOf('partly:') === 0);
          });
          var names = Array.from(new Set(offers.map(function (offer) { return offerNameFor(offer.offer_id); })));
          label = names.length ? names.join(', ') : 'No mapped offer';
        }
        if (nativeOption) {
          // Native selects paint their label attribute. Preserve the Studio
          // saved-value annotation when it is toggled in either order.
          var original = answer.getAttribute('label');
          var old = answer.p02OfferSuffix || '', bare = (original || answer.textContent).replace(old, '');
          var suffix = label ? ' · ' + label : '';
          if (suffix || old) {
            if (!suffix && bare === answer.textContent) answer.removeAttribute('label');
            else if (original !== bare + suffix) answer.setAttribute('label', bare + suffix);
          }
          answer.p02OfferSuffix = suffix;
        } else if (label) {
          if (!chip) {
            chip = frame.contentDocument.createElement('small');
            chip.setAttribute('data-p02-answer-offers', '');
            chip.style.cssText = 'display:block;width:100%;pointer-events:none;font:500 11px/1.4 system-ui';
            answer.appendChild(chip);
          }
          if (chip.textContent !== label) chip.textContent = label;
        } else if (chip) answer.removeChild(chip);
      });
    }
    function bindFrame() {
      var doc = frame && frame.contentDocument, next = doc && doc.getElementById('lg-studio-canvas-render');
      if (next !== region) {
        if (observer) observer.disconnect();
        region = next;
        if (region && typeof MutationObserver !== 'undefined') {
          observer = new MutationObserver(paintAnswers);
          observer.observe(region, { childList: true, subtree: true, attributes: true, attributeFilter: ['label'] });
        }
      }
      paintAnswers();
    }
    function reflect() {
      input.checked = !!toolbar && toolbar.getAttribute('aria-pressed') === 'true';
      bindFrame();
    }
    if (frame) frame.addEventListener('load', bindFrame);
    if (toolbar) {
      var stored; try { stored = window.localStorage.getItem(key); } catch (_) {}
      if (stored === '1' && toolbar.getAttribute('aria-pressed') !== 'true') toolbar.click();
      toolbar.addEventListener('click', function () {
        reflect(); try { window.localStorage.setItem(key, input.checked ? '1' : '0'); } catch (_) {}
      });
      on(input, 'change', function () { if (input.checked !== (toolbar.getAttribute('aria-pressed') === 'true')) toolbar.click(); reflect(); });
    }
    slot.fill = reflect;
  }

  var setup = { style: styleControls, media: mediaControls, date: dateControls, exclusive: exclusiveControl,
    offers: offerControls, tools: rowTools, destination: destinationControl, routing: routingControl };
  // On the developer page only (WI-03). It presses that page's "Mapping on canvas", so it waits until the Studio has wired it.
  var overlaySlot = document.querySelector('[data-developer-switch="offers"]');
  if (overlaySlot) window.addEventListener('load', function () { overlayControl(overlaySlot); overlaySlot.fill(); });
  inspector.widget('r6-p02-2', {
    mount: function (slot, ctx) {
      slot.p02id = ctx.controlId;
      setup[ctx.config.use](slot, ctx);
    },
    populate: function (record, slot, ctx) {
      var node = ctx.config.use === 'offers' ? selectedPart() : record;
      slot.p02row = ctx.row;
      var choice = attachedChoice(slot, node);
      if (choice && slot.closest('[data-builder-studio]')) {
        var entry = slot.closest('[data-insp-entry]');
        entry.querySelectorAll('[data-insp-group$="/answer-details-open-a-row"],[data-insp-group$="/this-answer-s-own-style"]').forEach(function (group) {
          var heading = group.querySelector('summary');
          var title = group.getAttribute('data-insp-group').endsWith('/this-answer-s-own-style') ? 'Answer style' : 'Answer details';
          heading.textContent = title + ': ' + (choice.label || String(ctx.row + 1));
        });
      }
      if (ctx.config.use !== 'routing' && ctx.config.use !== 'tools') {
        selectedFields(slot, ctx, !!choice);
      }
      slot.fill(record, choice);
    },
    collect: function (record, slot) { if (slot.apply) slot.apply(record); }
  });`,
  },
};
registerInspectorWidget(answersWidget);

const binaryIcons = Object.keys(LEADGEN_ICONS).filter(name => name !== "none").concat(SIGNAL_ICONS.map(icon => icon.value));
const binaryWidget: InspectorWidgetDef = {
  id: "r6-p02-3", lane: "3",
  owns: ["props.dyn.answer_media", "props.dyn.binary_look", "props.selected_marker",
    "props.dyn.tick_box", "props.dyn.linked_words", "props.dyn.answer_motion", "props.dyn.after_answer"],
  source: {
    kind: "script", html: () => "",
    script: String.raw`
  var api = window.__LG_INSPECTOR__;
  var icons = ${jsonForScriptTag(binaryIcons)};
  var splitLinks = ${embedFn(splitLinked)};
  var safeLink = ${embedFn(isSafeLinkUrl)};
  var sectionPanel = document.querySelector('[data-builder-studio] [data-insp-root]');
  var fills = { Filled: 'filled', Outline: 'outline', Soft: 'soft', 'Text link': 'link' };
  var sizes = { Small: 's', Medium: 'm', Large: 'l' };
  var kinds = { None: 'none', Emoji: 'emoji', Icon: 'icon', Picture: 'picture' };
  var allPaths = ['props.dyn.binary_look', 'props.dyn.answer_media', 'props.selected_marker',
    'props.dyn.tick_box', 'props.dyn.linked_words', 'props.dyn.answer_motion', 'props.dyn.after_answer'];
  var optionPaths = {
    'content/icon-on-each-answer': ['props.dyn.binary_look.media_kind'],
    'content/icon-place': ['props.dyn.answer_media.place'],
    'style/yes-button/look': ['props.dyn.binary_look.yes_fill'],
    'style/no-button/look': ['props.dyn.binary_look.no_fill'],
    'style/picked-answer-looks': ['props.dyn.binary_look.picked', 'props.selected_marker'],
    'style/box-size': ['props.dyn.binary_look.tick_size'],
    'style/text-size': ['props.dyn.binary_look.text_size'],
    'style/look': ['props.dyn.tick_box.look']
  };

  function inverse(list, value) {
    return Object.keys(list).find(function (k) { return list[k] === value; });
  }
  function option(select, value, caption) {
    var el = document.createElement('option');
    el.value = value;
    el.textContent = caption;
    select.appendChild(el);
  }
  function row(slot, suffix) {
    return slot.binaryRows[slot.binaryEntry + '/' + suffix];
  }
  function mark(slot, path, label) {
    var field = row(slot, path);
    if (!field) return;
    slot.binaryShown[path] = label;
    Array.from(field.querySelectorAll('[data-insp-option]')).forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-insp-option') === label));
    });
  }
  function get(slot, path) { return readPath(slot.binaryDraft, path); }
  function set(slot, path, value) { writePath(slot.binaryDraft, path, value); }
  function style(slot, field, value) { set(slot, 'props.dyn.binary_look.' + field, value); }
  function mediaKind(slot, inferred) {
    var explicit = get(slot, 'props.dyn.binary_look.media_kind');
    if (!inferred && inverse(kinds, explicit)) return explicit;
    var items = get(slot, 'props.dyn.answer_media.items') || {};
    var present = new Set();
    Object.values(items).forEach(function (item) {
      if (item && (item.kind === 'emoji' || item.kind === 'icon' || item.kind === 'picture')) present.add(item.kind);
    });
    return present.size === 1 ? present.values().next().value : present.size > 1 ? 'mixed' : 'none';
  }
  function pictureInputs(block) {
    return { key: block.querySelector('[data-binary-picture]'), alt: block.querySelector('[data-binary-alt]') };
  }
  function paintPair(slot) {
    var items = get(slot, 'props.dyn.answer_media.items') || {};
    var kind = mediaKind(slot);
    Array.from(slot.querySelectorAll('[data-binary-answer]')).forEach(function (block) {
      var key = block.getAttribute('data-binary-answer');
      var saved = items[key] || {};
      var choiceKind = kind === 'mixed' ? saved.kind : kind;
      var hasKind = saved.kind === choiceKind;
      block.binaryKind = choiceKind;
      // With no media yet, entering an emoji here is also a valid first edit.
      if (sectionPanel) block.hidden = !choiceKind || choiceKind === 'none';
      else if (kind === 'none' && !get(slot, 'props.dyn.binary_look.media_kind')) block.binaryKind = 'emoji';
      Array.from(block.querySelectorAll('[data-binary-fields]')).forEach(function (part) {
        part.hidden = part.getAttribute('data-binary-fields') !== block.binaryKind;
      });
      block.querySelector('[data-binary-emoji]').value = hasKind ? saved.emoji || '' : '';
      block.querySelector('[data-binary-icon]').value = hasKind ? saved.icon || '' : '';
      var picture = pictureInputs(block);
      picture.key.value = hasKind ? saved.media || '' : '';
      picture.alt.value = hasKind ? saved.alt || '' : '';
    });
    var status = row(slot, 'content/icon-on-each-answer').querySelector('[data-binary-mixed]');
    status.hidden = kind !== 'mixed';
    mark(slot, 'content/icon-on-each-answer', inverse(kinds, kind));
  }
  function updateItem(slot, block) {
    var key = block.getAttribute('data-binary-answer');
    var item, value, picture, old = get(slot, 'props.dyn.answer_media.items.' + key);
    if (block.binaryKind === 'emoji' || block.binaryKind === 'icon') {
      value = block.querySelector('[data-binary-' + block.binaryKind + ']').value;
      if (value) {
        item = old && old.kind === block.binaryKind ? Object.assign({}, old) : { kind: block.binaryKind };
        item[block.binaryKind] = value;
      }
    } else if (block.binaryKind === 'picture') {
      picture = pictureInputs(block);
      if (picture.key.value || picture.alt.value) {
        item = Object.assign({}, old && old.kind === 'picture' ? old : {}, { kind: 'picture', media: picture.key.value, alt: picture.alt.value });
      }
    }
    if (item && !get(slot, 'props.dyn.answer_media.place')) set(slot, 'props.dyn.answer_media.place', 'left');
    set(slot, 'props.dyn.answer_media.items.' + key, item);
    var media = get(slot, 'props.dyn.answer_media');
    if (media && media.items && !Object.keys(media.items).length) delete media.items;
    var kind = mediaKind(slot);
    row(slot, 'content/icon-on-each-answer').querySelector('[data-binary-mixed]').hidden = kind !== 'mixed';
    mark(slot, 'content/icon-on-each-answer', inverse(kinds, kind));
  }
  function mountPair(slot) {
    var status = document.createElement('span');
    status.className = 'form-help';
    status.setAttribute('data-binary-mixed', '');
    status.textContent = 'Yes and No use different media types.';
    status.hidden = true;
    row(slot, 'content/icon-on-each-answer').appendChild(status);
    ['true', 'false'].forEach(function (key) {
      var name = key === 'true' ? 'Yes' : 'No';
      var block = document.createElement('fieldset');
      block.setAttribute('data-binary-answer', key);
      block.innerHTML = '<legend class="form-label">' + name + '</legend>' +
        '<label data-binary-fields="emoji">Emoji<input type="text" class="form-input" data-binary-emoji aria-label="Emoji for ' + name + '"></label>' +
        '<label data-binary-fields="icon">Icon<select class="form-select" data-binary-icon aria-label="Icon for ' + name + '"></select></label>' +
        '<div data-binary-fields="picture"><label>Picture<input type="text" class="form-input" data-binary-picture aria-label="Picture for ' + name + '"></label> ' +
        '<button type="button" class="btn btn-sm btn-outline" data-binary-pick>Choose picture</button>' +
        '<label>Picture description<input class="form-input" data-binary-alt aria-label="Picture description for ' + name + '"></label></div>';
      var icon = block.querySelector('[data-binary-icon]');
      option(icon, '', 'None');
      icons.forEach(function (id) { option(icon, id, id.replace(/-/g, ' ')); });
      function changed() { updateItem(slot, block); }
      block.addEventListener('input', changed);
      block.addEventListener('change', changed);
      block.querySelector('[data-binary-pick]').addEventListener('click', function (event) {
        event.stopPropagation();
        var editing = slot.binaryId;
        var input = pictureInputs(block).key;
        if (!api.studio || !api.studio.openMediaPicker) return;
        api.studio.openMediaPicker({ input: input, onpick: function () {
          if (slot.binaryId !== editing || block.binaryKind !== 'picture') return;
          changed();
          api.onInput(slot.binaryControl);
        } });
      });
      slot.appendChild(block);
    });
  }
  function cardParent(slot) {
    var ref = typeof findRef === 'function' && findRef(slot.binaryId);
    return ref && ref.parent && ref.parent.type === 'CardPanel' ? ref.parent : undefined;
  }
  function mountCard(slot) {
    slot.innerHTML = '<button type="button" class="btn btn-sm btn-outline" data-binary-card="wrap">Put it in a card</button> ' +
      '<button type="button" class="btn btn-sm btn-outline" data-binary-card="remove">Take it out of the card</button>';
    slot.addEventListener('click', function (event) {
      var button = event.target.closest('[data-binary-card]');
      if (!button || button.disabled) return;
      event.stopPropagation();
      var id = slot.binaryId;
      var parent = cardParent(slot);
      var changed;
      if (button.getAttribute('data-binary-card') === 'wrap' && !parent) changed = wrapSelection(id, 'CardPanel');
      else if (parent && parent.children.length === 1) changed = ungroupSelection(parent.question_id);
      else if (parent) changed = moveOutOfContainer(id);
      if (changed) selectComponent(id);
    });
  }
  function removeEmpty(slot, path) {
    var value = get(slot, path);
    if (value && !Object.keys(value).length && readPath(slot.binaryOriginal, path) === undefined) set(slot, path, undefined);
  }
  function editOption(slot, path, label) {
    if (!optionPaths[path] || slot.binaryShown[path] === label) return false;
    var tickPaths = ['props.dyn.tick_box', 'props.dyn.linked_words', 'props.dyn.answer_motion', 'props.dyn.after_answer'];
    if (path === 'style/look' && slot.binaryShown[path] === 'Yes / No buttons' && slot.consentBeforeButtons) {
      tickPaths.forEach(function (key) { set(slot, key, readPath(slot.consentBeforeButtons, key)); });
    }
    var restore = label === slot.binaryInitial[path];
    if (path === 'content/icon-on-each-answer' && readPath(slot.binaryOriginal, optionPaths[path][0]) === undefined) {
      restore = restore && kinds[label] === mediaKind(slot, true);
    }
    if (path === 'content/icon-place' && get(slot, 'props.dyn.answer_media.items') && !readPath(slot.binaryOriginal, 'props.dyn.answer_media.place')) {
      restore = false;
    }
    if (restore) {
      optionPaths[path].forEach(function (key) { set(slot, key, readPath(slot.binaryOriginal, key)); });
      removeEmpty(slot, 'props.dyn.binary_look');
      removeEmpty(slot, 'props.dyn.answer_media');
      if (path === 'content/icon-on-each-answer') paintPair(slot);
      return true;
    }
    if (path === 'content/icon-on-each-answer') {
      style(slot, 'media_kind', kinds[label]);
      paintPair(slot);
    } else if (path === 'content/icon-place') {
      set(slot, 'props.dyn.answer_media.place', label === 'Right' ? 'right' : 'left');
    } else if (path === 'style/yes-button/look' || path === 'style/no-button/look') {
      style(slot, path === 'style/yes-button/look' ? 'yes_fill' : 'no_fill', fills[label]);
    } else if (path === 'style/picked-answer-looks') {
      style(slot, 'picked', label === 'Outline' ? 'outline' : undefined);
      set(slot, 'props.selected_marker', label === 'Outline' ? undefined : label === 'Filled' ? 'wash' : 'mark');
    } else if (path === 'style/look') {
      if (label === 'Yes / No buttons') {
        slot.consentBeforeButtons = cloneRecord(slot.binaryDraft);
        set(slot, 'props.dyn.tick_box', undefined);
        set(slot, 'props.dyn.linked_words', undefined);
        var motion = get(slot, 'props.dyn.answer_motion');
        if (motion) {
          delete motion.ticked; delete motion.wrong;
          if (!Object.keys(motion).length) set(slot, 'props.dyn.answer_motion', undefined);
        }
        var after = get(slot, 'props.dyn.after_answer');
        if (after && after.message_valid !== undefined) {
          if (after.then) delete after.message_valid;
          else set(slot, 'props.dyn.after_answer', undefined);
        }
      } else set(slot, 'props.dyn.tick_box.look', label === 'Switch' ? 'switch' : undefined);
    } else if (path === 'style/box-size' || path === 'style/text-size') {
      style(slot, path === 'style/box-size' ? 'tick_size' : 'text_size', sizes[label]);
    }
    var look = get(slot, 'props.dyn.binary_look');
    if (look && !Object.keys(look).length) set(slot, 'props.dyn.binary_look', undefined);
    return true;
  }
  // The canvas is a script-free document. L2 builds consent controls at runtime
  // in Play and on the visitor page. Recreate that native label on a canvas
  // repaint, retaining the Studio's existing selection and component chrome.
  var canvas = document.getElementById('lg-studio-canvas-frame');
  var canvasRegion, canvasObserver;
  function drawConsentCanvas() {
    if (!canvasRegion || !api.studio || !api.studio.draftSection) return;
    var hosts = Array.from(canvasRegion.querySelectorAll('[data-component-type="TwoButtonYesNo"]')).filter(function (host) { return !host.binaryDrawn; });
    if (!hosts.length) return;
    var byId = new Map();
    function indexParts(nodes) {
      (nodes || []).forEach(function (n) {
        if (n.type === 'TwoButtonYesNo') byId.set(n.question_id, n.props || {});
        if (n.children) indexParts(n.children);
      });
    }
    var draft = api.studio.draftSection();
    indexParts(canvasRegion.drawnParts || (draft.content && draft.content.components));
    var doc = canvas.contentDocument;
    hosts.forEach(function (host) {
      var props = byId.get(host.getAttribute('data-question-id'));
      var yes = host.querySelector('button[data-lg-choice="true"]');
      var no = host.querySelector('button[data-lg-choice="false"]');
      if (!props || !yes || !no) return;
      host.binaryDrawn = true;
      var value = props.defaultValue !== undefined ? props.defaultValue : props.default;
      if (typeof value === 'boolean') {
        [yes, no].forEach(function (button) {
          var chosen = button.getAttribute('data-lg-choice') === String(value);
          button.setAttribute('aria-checked', String(chosen));
          button.classList[chosen ? 'add' : 'remove']('lg-selected');
        });
      }
      var tick = props.dyn && props.dyn.tick_box;
      if (!tick) return;
      var label = doc.createElement('label');
      label.className = 'l2-tick-label';
      label.setAttribute('data-binary-consent-preview', '');
      // As dynamic/l2/client/tick-box.ts draws it for the visitor: the words on the box's line, a switch in the middle.
      label.style.cssText = 'display:flex;align-items:' + (tick.look === 'switch' ? 'center' : 'baseline') + ';grid-column:1/-1;gap:.5em';
      if (yes.closest('[data-lg-height-shown]') && yes.style.minHeight) label.style.cssText +=
        ';display:grid;grid-template-columns:auto minmax(0,1fr);align-content:center;box-sizing:border-box;min-height:' + yes.style.minHeight;
      var box = doc.createElement('input');
      box.type = 'checkbox';
      box.setAttribute('data-l2-tick', '');
      box.setAttribute('tabindex', '-1');
      box.style.cssText = 'flex:none;margin:0;pointer-events:none;inline-size:1em;block-size:1em';
      if (tick.look === 'switch') {
        label.setAttribute('data-l2-switch', '');
        box.setAttribute('role', 'switch');
        box.style.cssText += ';appearance:none;inline-size:2.5em;block-size:1.5em;border:.125em solid currentColor;border-radius:1em';
      }
      var checked = yes.getAttribute('aria-checked') === 'true';
      box.checked = checked;
      if (tick.look === 'switch') box.setAttribute('aria-checked', String(checked));
      label.appendChild(box);
      var text = doc.createElement('span');
      var links = props.dyn.linked_words && props.dyn.linked_words.links;
      var caption = typeof props.yesLabel === 'string' ? props.yesLabel : 'Yes';
      splitLinks(caption, Array.isArray(links) ? links.filter(function (link) {
        return link && typeof link.words === 'string' && (safeLink(link.url) || typeof link.popup === 'string');
      }) : []).forEach(function (part) {
        if (!part.link) { text.appendChild(doc.createTextNode(part.text)); return; }
        var link = doc.createElement('span');
        link.setAttribute('data-l2-link', '');
        link.style.textDecoration = 'underline';
        link.textContent = part.text;
        text.appendChild(link);
      });
      label.appendChild(text);
      // A rule, not a style of its own: a picked box size still wins.
      if (!doc.getElementById('lg-binary-canvas-tick')) {
        var font = doc.createElement('style');
        font.setAttribute('id', 'lg-binary-canvas-tick');
        font.textContent = '[data-l2-tick]{font:inherit;color:inherit;accent-color:currentColor}';
        doc.head.appendChild(font);
      }
      if (tick.look === 'switch' && !doc.getElementById('lg-binary-canvas-switch')) {
        var css = doc.createElement('style');
        css.setAttribute('id', 'lg-binary-canvas-switch');
        css.textContent = '[data-binary-consent-preview] [role=switch]{display:flex;align-items:center;padding:.125em}' +
          '[data-binary-consent-preview] [role=switch]::before{content:"";width:1em;height:1em;border-radius:50%;background:currentColor}' +
          '[data-binary-consent-preview] [role=switch]:checked{background:var(--lg-dyn-role-brand_primary,var(--lg-primary))}' +
          '[data-binary-consent-preview] [role=switch]:checked::before{margin-inline-start:auto;background:var(--lg-dyn-role-button_primary_text,var(--lg-card))}';
        doc.head.appendChild(css);
      }
      yes.style.display = 'none';
      no.style.display = 'none';
      yes.parentNode.insertBefore(label, yes);
    });
  }
  function bindConsentCanvas() {
    var doc = canvas.contentDocument;
    var region = doc && doc.getElementById('lg-studio-canvas-render');
    if (region === canvasRegion) return;
    if (canvasObserver) canvasObserver.disconnect();
    canvasRegion = region;
    if (!region) return;
    if (typeof MutationObserver !== 'undefined') {
      canvasObserver = new MutationObserver(drawConsentCanvas);
      canvasObserver.observe(region, { childList: true, subtree: true });
    }
    drawConsentCanvas();
  }
  if (canvas) {
    canvas.addEventListener('load', bindConsentCanvas);
    Promise.resolve().then(bindConsentCanvas);
  }
  api.widget('r6-p02-3', {
    mount: function (slot, ctx) {
      slot.binaryControl = ctx.controlId;
      slot.binaryEntry = ctx.controlId.split('/')[0];
      slot.binaryRows = ctx.covered;
      if (ctx.config.use === 'yes-no') mountPair(slot);
      else mountCard(slot);
      Object.keys(ctx.covered).forEach(function (id) {
        var path = id.slice(slot.binaryEntry.length + 1);
        var field = ctx.covered[id];
        field.addEventListener('click', function (event) {
          var button = event.target.closest('[data-insp-option]');
          if (!button || button.disabled) return;
          event.stopPropagation();
          var label = button.getAttribute('data-insp-option');
          if (!editOption(slot, path, label)) return;
          mark(slot, path, label);
          api.onInput(id);
          if (path === 'style/look' && label === 'Yes / No buttons' && api.studio && api.studio.selected) {
            // Flush the outgoing consent session, then resolve the Yes / No entry for the same question.
            api.select(api.studio.selected());
            api.studio.select(slot.binaryId);
          }
        });
      });
    },
    populate: function (record, slot, ctx) {
      slot.binaryId = record.question_id;
      slot.binaryShown = Object.create(null);
      slot.consentBeforeButtons = undefined;
      slot.binaryOriginal = cloneRecord(record);
      slot.binaryDraft = cloneRecord(record);
      var look = get(slot, 'props.dyn.binary_look') || {};
      if (ctx.config.use === 'yes-no') {
        paintPair(slot);
        mark(slot, 'content/icon-place', get(slot, 'props.dyn.answer_media.place') === 'right' ? 'Right' : 'Left');
        mark(slot, 'style/yes-button/look', inverse(fills, look.yes_fill) || (sectionPanel ? 'Outline' : 'Filled'));
        mark(slot, 'style/no-button/look', inverse(fills, look.no_fill) || 'Outline');
        mark(slot, 'style/picked-answer-looks', look.picked === 'outline' ? 'Outline' :
          get(slot, 'props.selected_marker') === 'mark' ? 'Tick mark' : 'Filled');
      } else {
        var tick = get(slot, 'props.dyn.tick_box');
        mark(slot, 'style/look', !tick ? 'Yes / No buttons' : tick.look === 'switch' ? 'Switch' : 'Tick box');
        mark(slot, 'style/box-size', inverse(sizes, look.tick_size) || 'Medium');
        mark(slot, 'style/text-size', inverse(sizes, look.text_size) || 'Small');
        var parent = cardParent(slot);
        slot.querySelector('[data-binary-card="wrap"]').disabled = !!parent;
        slot.querySelector('[data-binary-card="remove"]').disabled = !parent;
      }
      slot.binaryInitial = Object.assign({}, slot.binaryShown);
    },
    collect: function (scratch, slot) {
      allPaths.forEach(function (path) {
        var before = readPath(slot.binaryOriginal, path);
        var after = readPath(slot.binaryDraft, path);
        if (JSON.stringify(before) !== JSON.stringify(after)) {
          writePath(scratch, path, replayValue(before, after, readPath(scratch, path)));
        }
      });
    }
  });`,
  },
};
registerInspectorWidget(binaryWidget);
