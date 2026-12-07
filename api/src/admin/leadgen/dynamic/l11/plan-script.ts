import { PIXEL_FIELDS, PIXEL_WALK, pixelFieldIssue, PRESETS } from "../../../../public/leadgen/dynamic/l11/shared/presets";
import { DYN_MOMENTS, DYN_MOMENT_LABELS } from "../../../../public/leadgen/dynamic/shared/moments";
import { SPAN_TOKEN_RE } from "../../../../public/leadgen/dynamic/shared/variables";
import { jsonForScriptTag, L11_AREA_GLOBAL } from "./connectors-ui";
import { ACCOUNT_ACTIONS, GROUP_LABELS, RULE_FLAGS } from "./plan-ui";

const planPresets = Object.fromEntries(Object.values(PRESETS).map(({ key, groups, defaultCells }) =>
  [key, { groups, defaultCells }]));

export const PLAN_SCRIPT = String.raw`(function () {
  var panel = document.querySelector('[data-l11-connectors]');
  var grid = panel && panel.querySelector('[data-l11-grid]');
  var access = window[${JSON.stringify(L11_AREA_GLOBAL)}];
  if (!grid || !access) return;
  var moments = ${jsonForScriptTag(DYN_MOMENTS)};
  var labels = ${jsonForScriptTag(DYN_MOMENT_LABELS)};
  var presets = ${jsonForScriptTag(planPresets)};
  var pixelFields = ${jsonForScriptTag(PIXEL_FIELDS)};
  var pixelWalk = ${jsonForScriptTag(PIXEL_WALK)};
  var pixelFieldIssue = ${pixelFieldIssue.toString()};
  var actions = ${jsonForScriptTag(ACCOUNT_ACTIONS)};
  var groups = ${jsonForScriptTag(GROUP_LABELS)};
  var flags = ${jsonForScriptTag(RULE_FLAGS)};
  var slotToken = ${SPAN_TOKEN_RE};
  var sections = JSON.parse(panel.querySelector('script[data-l11-sections]').textContent).sections;
  var screens = new Map(sections.map(function (section) { return [section.public_id, section.name]; }));
  var quote = panel.getAttribute('data-quote-public-id');
  var dialog = panel.querySelector('dialog[data-l11-cell]');
  var bodyTemplate = dialog.querySelector('[data-l11-cell-body]').cloneNode(true);
  var fieldTemplate = panel.querySelector('[data-l11-field-template]');
  var fieldNumber = 0;
  var catalog;

  function append(parent, tag, text) {
    var node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return parent.appendChild(node);
  }

  function remove(node) { node.parentNode.removeChild(node); }
  function named(root, name) { return root.querySelector('[name="' + name + '"]'); }
  function option(select, value, label) {
    var item = append(select, 'option', label);
    item.value = value;
    return item;
  }

  function cellsAt(area, moment) {
    return area.plan.filter(function (row) { return row.moment === moment; })
      .flatMap(function (row) { return row.cells; });
  }

  function cellName(connector, cell) {
    return connector.kind === 'app_account' ? actions[cell.op] || cell.event : cell.event;
  }

  function badgeLabels(rules) {
    var badges = flags.filter(function (flag) { return rules[flag[0]]; }).map(function (flag) { return flag[2]; });
    if (rules.browser_only) badges.push('Browser only');
    if (rules.how_often === 'page') badges.push('Once per page');
    if (rules.how_often === 'session') badges.push('Once per visit');
    var filter = rules.screens || [];
    if (filter.length === 1) badges.push(screens.get(filter[0]) || filter[0]);
    if (filter.length > 1) badges.push(filter.length + ' screens');
    if (rules.parts && rules.parts.length) badges.push(rules.parts.length === 1 ? '1 part' : rules.parts.length + ' parts');
    if (rules.require && rules.require.length) badges.push('Requires ' + rules.require.join(', '));
    return badges;
  }

  function renderGrid(area) {
    var head = grid.querySelector('thead tr');
    head.textContent = '';
    append(head, 'th', 'Moment').setAttribute('scope', 'col');
    area.connectors.forEach(function (connector) { append(head, 'th', connector.name).setAttribute('scope', 'col'); });
    var body = grid.querySelector('tbody');
    body.textContent = '';
    moments.forEach(function (moment) {
      var row = append(body, 'tr');
      row.setAttribute('data-l11-moment', moment);
      append(row, 'th', labels[moment]).setAttribute('scope', 'row');
      var cells = cellsAt(area, moment);
      area.connectors.forEach(function (connector) {
        var td = append(row, 'td');
        td.setAttribute('data-l11-connector', connector.id);
        cells.forEach(function (cell) {
          if (cell.connector_id !== connector.id) return;
          var line = append(td, 'div');
          var button = append(line, 'button', cellName(connector, cell));
          button.className = 'btn btn-secondary btn-sm';
          button.setAttribute('type', 'button');
          button.setAttribute('data-l11-cell-key', cell.key);
          badgeLabels(cell.rules).forEach(function (text) { append(line, 'span', text).className = 'badge'; });
        });
        var add = append(td, 'button', '+');
        add.className = 'btn btn-outline btn-sm';
        add.setAttribute('type', 'button');
        add.setAttribute('aria-label', 'Add cell for ' + labels[moment] + ' and ' + connector.name);
      });
    });
  }

  function closeEditor() {
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  }

  // Always merge into the latest area. A quote can have several rows for the same moment.
  function writeCells(moment, connector, matches, replacements, mustExist) {
    var area = access.get();
    if (area.connectors.some(function (item) { return item.id === connector.id; })) {
      var previous = cellsAt(area, moment);
      var index = previous.findIndex(matches);
      if (mustExist && index < 0) { closeEditor(); return; }
      var cells = previous.filter(function (cell) { return !matches(cell); });
      cells.splice.apply(cells, [index < 0 ? cells.length : index, 0].concat(replacements));
      var position = area.plan.findIndex(function (row) { return row.moment === moment; });
      var plan = area.plan.filter(function (row) { return row.moment !== moment; });
      if (cells.length) plan.splice(position < 0 ? plan.length : position, 0, { moment: moment, cells: cells });
      access.set(Object.assign({}, area, { plan: plan }));
    }
    closeEditor();
  }

  function variableLabels() {
    return fetch('/api/admin/leadgen/dyn/variables?quote_id=' + encodeURIComponent(quote)).then(function (response) {
      if (!response.ok) throw new Error();
      return response.json();
    }).then(function (data) {
      var names = new Map();
      data.groups.forEach(function (group) {
        group.items.forEach(function (item) { names.set(item.id, item.label); });
      });
      return names;
    });
  }

  // Rows opened after page load use the same quote catalog until the picker owns the preview.
  function restoreChips(box, input, button, spans) {
    var refs = [];
    input.value.replace(slotToken, function (token, key) {
      if (Object.prototype.hasOwnProperty.call(spans, key)) refs.push(spans[key].var);
      return token;
    });
    if (!refs.length) return;
    var preview = append(box, 'div');
    preview.setAttribute('role', 'group');
    preview.setAttribute('aria-label', 'Inserted variables');
    function clear() { preview.hidden = true; }
    button.addEventListener('click', clear);
    input.addEventListener('input', clear);
    if (!catalog) {
      catalog = variableLabels().catch(function () { catalog = undefined; return new Map(); });
    }
    catalog.then(function (names) {
      refs.forEach(function (ref) { append(preview, 'span', names.get(ref) || 'Unavailable variable').className = 'badge'; });
    });
  }

  function readPicked(input, format) {
    function invalid() { return new Error('Choose a variable with + Variable, or choose Fixed value.'); }
    var spans;
    try { spans = JSON.parse(input.getAttribute('data-dyn-spans')); } catch (error) { throw invalid(); }
    if (!spans || typeof spans !== 'object' || Array.isArray(spans)) throw invalid();
    var picked = false;
    input.value.replace(slotToken, function (token, key) {
      if (!Object.prototype.hasOwnProperty.call(spans, key) || !spans[key] || typeof spans[key].var !== 'string') throw invalid();
      picked = true;
      if (format === 'words') spans[key].format = 'words';
      else if (format === 'none' && spans[key].format === 'words') delete spans[key].format;
      return token;
    });
    if (!picked) throw invalid();
    return { template: input.value, spans: spans };
  }

  function fieldEditor(parent, field, groupKeys, fieldChoices) {
    var row = document.importNode(fieldTemplate.content, true).querySelector('[data-l11-cell-field]');
    parent.appendChild(row);
    function find(selector) { return row.querySelector(selector); }
    var name = named(row, 'field_name');
    var originalName = field ? field.name : '';
    if (fieldChoices) {
      var label = name.parentNode;
      remove(name);
      name = append(label, 'select');
      name.className = 'form-select';
      name.setAttribute('name', 'field_name');
      name.setAttribute('aria-label', 'Field');
      option(name, '', 'Choose a field');
      fieldChoices.forEach(function (key) { option(name, key, key); });
      if (field && (field.group === 'user' || field.group === 'user_data') && field.name.indexOf('user_data.') !== 0) {
        originalName = 'user_data.' + field.name;
      }
      // Existing mappings may pick another item index or use a legacy field.
      if (originalName && !fieldChoices.includes(originalName)) option(name, originalName, originalName);
    }
    name.value = originalName;
    var mode = named(row, 'source_kind');
    var variable = named(row, 'variable');
    var fixed = named(row, 'fixed');
    var change = named(row, 'change');
    var fallback = named(row, 'default_text');
    var group = named(row, 'group');
    var source = field && field.source;
    var id = 'l11-plan-source-' + (++fieldNumber);
    variable.setAttribute('id', id);
    find('[data-l11-source-label]').setAttribute('for', id);
    var picker = find('[data-dyn-var-target]');
    picker.setAttribute('data-dyn-var-target', id);
    picker.setAttribute('data-quote-id', quote);
    var picked = false;
    variable.addEventListener('input', function () { picked = true; });

    if (source && 'template' in source) {
      variable.value = source.template;
      variable.setAttribute('data-dyn-spans', JSON.stringify(source.spans));
      restoreChips(find('[data-l11-variable]'), variable, picker, source.spans);
    } else if (source && 'const' in source) {
      mode.value = 'fixed';
      fixed.value = String(source['const']);
    } else if (source) {
      option(mode, 'stored', source.event ? 'Event detail \u00b7 ' + source.event : 'Saved key \u00b7 ' + source.vault);
      mode.value = 'stored';
    }

    var transforms = (field && field.transforms) || [];
    if (fieldChoices) {
      var supportedChanges = ['none', 'words', 'lower', 'upper', 'trim', 'number', 'text'];
      var savedChanges = transforms.map(function (t) { return typeof t === 'string' ? t : 'default'; });
      change.querySelectorAll('option').forEach(function (item) {
        if (!supportedChanges.includes(item.value) && !savedChanges.includes(item.value)) remove(item);
      });
    }
    var words = source && source.spans && Object.values(source.spans).some(function (span) { return span.format === 'words'; });
    var steps = (words ? ['words'] : []).concat(transforms.map(function (t) { return typeof t === 'string' ? t : 'default'; }));
    var initialChange = steps.length > 1 ? 'pipeline' : steps[0] || 'none';
    if (initialChange === 'pipeline') {
      var names = steps.map(function (step) { return change.querySelector('option[value="' + step + '"]').textContent; });
      option(change, 'pipeline', names.join(' \u2192 '));
    }
    change.value = initialChange;
    if (initialChange === 'default') fallback.value = transforms[0].default;
    function showSource() {
      find('[data-l11-variable]').hidden = mode.value !== 'variable';
      find('[data-l11-fixed]').hidden = mode.value !== 'fixed';
      var wordsOption = change.querySelector('option[value="words"]');
      wordsOption.disabled = mode.value !== 'variable';
      if (wordsOption.disabled && change.value === 'words') change.value = 'none';
      find('[data-l11-default]').hidden = change.value !== 'default';
    }
    showSource();
    mode.addEventListener('change', showSource);
    change.addEventListener('change', showSource);

    var defaultGroup = groupKeys.includes('event') ? 'event' : 'custom';
    if (groupKeys.length) {
      groupKeys.forEach(function (key) { option(group, key, groups[key]); });
      if (field && field.group && !groupKeys.includes(field.group)) option(group, field.group, groups[field.group]);
      group.value = (field && field.group) || defaultGroup;
    } else remove(find('[data-l11-group]'));

    function read() {
      if (fieldChoices && !name.value) throw new Error('Choose a field from the list.');
      if (!name.value.trim() || name.value.length > 60) throw new Error('Enter a field name of 1 to 60 characters.');
      var result = Object.assign({}, field, { name: name.value });
      if (fieldChoices && field) {
        if (name.value === originalName) result.name = field.name;
        else delete result.group;
      }
      if (mode.value === 'variable') {
        var format;
        if (picked || change.value !== initialChange) {
          if (change.value === 'words' || (change.value === 'pipeline' && words)) format = 'words';
          else if (change.value !== initialChange) format = 'none';
        }
        result.source = readPicked(variable, format);
      }
      if (mode.value === 'fixed') result.source = source && 'const' in source && String(source['const']) === fixed.value
        ? source : { 'const': fixed.value };
      // Only event fields can keep an omitted group in the saved plan.
      if (groupKeys.length && (!field || field.group !== undefined || group.value !== 'event')) result.group = group.value;
      if (change.value === 'default') result.transforms = [{ default: fallback.value }];
      else if (change.value !== 'pipeline') {
        if (!['none', 'words'].includes(change.value)) result.transforms = [change.value];
        else if (transforms.length) delete result.transforms;
      }
      return result;
    }
    return { row: row, read: read };
  }

  function selected(select) {
    return Array.from(select.querySelectorAll('option')).filter(function (item) { return item.selected; })
      .map(function (item) { return item.value; });
  }

  function saveFilter(result, key, select) {
    var ids = selected(select);
    var saved = result[key];
    if (saved && saved.length === ids.length && saved.every(function (id) { return ids.includes(id); })) return;
    if (saved || ids.length) result[key] = ids;
  }

  function fillFilter(select, choices, saved, keepMissing) {
    select.textContent = '';
    choices.forEach(function (label, id) { option(select, id, label).selected = saved.includes(id); });
    // Preserve an existing rule if a screen or part has since been removed.
    if (keepMissing) saved.forEach(function (id) {
      if (!choices.has(id)) option(select, id, id + ' (unavailable)').selected = true;
    });
  }

  function ruleEditor(form, moment, connector, rules) {
    if (connector.kind !== 'facebook') {
      remove(named(form, 'only_if_browser_fired').closest('label'));
      remove(named(form, 'browser_only').closest('label'));
    }
    var checks = form.querySelectorAll('[data-l11-flag], [name="browser_only"]');
    checks.forEach(function (input) { input.checked = !!rules[input.getAttribute('name')]; });
    var often = named(form, 'how_often');
    often.value = rules.how_often || 'always';
    var screen = named(form, 'screens');
    fillFilter(screen, screens, rules.screens || [], true);
    var part = named(form, 'parts');
    function fillParts(ids, keepMissing) {
      var filter = selected(screen);
      var choices = new Map();
      sections.forEach(function (section) {
        if (!filter.length || filter.includes(section.public_id)) section.parts.forEach(function (p) { choices.set(p.id, p.label); });
      });
      fillFilter(part, choices, ids, keepMissing);
    }
    if (moment === 'part_seen') {
      fillParts(rules.parts || [], true);
      screen.addEventListener('change', function () { fillParts(selected(part), false); });
    } else remove(form.querySelector('[data-l11-parts]'));
    return function () {
      var result = Object.assign({}, rules);
      checks.forEach(function (input) {
        var key = input.getAttribute('name');
        if (input.checked || key in rules) result[key] = input.checked;
      });
      if (often.value !== 'always' || rules.how_often !== undefined) result.how_often = often.value;
      saveFilter(result, 'screens', screen);
      if (moment === 'part_seen') saveFilter(result, 'parts', part);
      return result;
    };
  }

  function closestScreen(key) {
    if (screens.has(key)) return key;
    function words(name) {
      return name.replace(/([a-z])([A-Z])/g, '$1 $2').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase().match(/[a-z0-9]+/g) || [];
    }
    function subjects(tokens) {
      return tokens.filter(function (word) { return !/^(interstitial|page|screen|step|the|your|our|my)$/.test(word); });
    }
    var walkWords = words(key);
    var topic = subjects(walkWords);
    var ordered = walkWords.join(' ');
    var unordered = walkWords.slice().sort().join(' ');
    var best = 0;
    var closest = '';
    screens.forEach(function (name, id) {
      var candidate = words(name);
      var parts = subjects(candidate);
      var score = 0;
      if (candidate.join(' ') === ordered) score = 4;
      else if (candidate.slice().sort().join(' ') === unordered || candidate.join('') === walkWords.join('')) score = 3;
      else if (topic.length && topic.every(function (word) { return parts.includes(word); })) score = 1 + topic.length / parts.length;
      if (score > best) { best = score; closest = id; }
      else if (score === best) closest = '';
    });
    return closest;
  }

  // Keep missing mappings inside the dialog. The stored rule always uses IDs
  // from this quote, including when several cells use the same walk screen.
  function walkScreens(form, batch) {
    var group = form.querySelector('[data-l11-walk-screens]');
    var matches = new Map();
    function match(key) {
      if (matches.has(key)) return matches.get(key);
      var target = closestScreen(key);
      if (!target) {
        group.hidden = false;
        var title = key.replace(/_/g, ' ');
        var label = append(group, 'label', title);
        label.className = 'form-label';
        target = append(label, 'select');
        target.className = 'form-select';
        target.setAttribute('data-l11-walk-screen', key);
        target.setAttribute('aria-label', 'Choose a screen for ' + title);
        option(target, '', 'Not on this quote');
        screens.forEach(function (name, id) { option(target, id, name); });
      }
      matches.set(key, target);
      return target;
    }
    function withScreens(cell, ids) {
      return Object.assign({}, cell, { rules: Object.assign({}, cell.rules, { screens: Array.from(new Set(ids)) }) });
    }
    var mapped = batch.map(function (cell) {
      if (!cell.rules.screens) return cell;
      return withScreens(cell, cell.rules.screens.map(match).filter(function (target) { return typeof target === 'string'; }));
    });
    return { first: mapped[0], complete: function (first) {
      return mapped.flatMap(function (entry, index) {
        var cell = index === 0 ? first : entry;
        var original = batch[index].rules.screens;
        if (!original || !original.length) return [cell];
        var ids = (cell.rules.screens || []).slice();
        original.forEach(function (key) {
          var target = matches.get(key);
          if (typeof target !== 'string' && screens.has(target.value)) ids.push(target.value);
        });
        return ids.length ? [withScreens(cell, ids)] : [];
      });
    } };
  }

  function openCell(moment, connector, original) {
    var choices = pixelFields[connector.kind];
    var preset = presets[connector.preset];
    var groupKeys = connector.kind === 'facebook' ? presets.facebook_server.groups : (preset && !choices ? preset.groups : []);
    var walk = (choices ? pixelWalk[connector.kind][moment] : preset && preset.defaultCells[moment]) || [];
    function sameConnector(cell) { return cell.connector_id === connector.id; }
    function sameCell(cell) { return original && cell.key === original.key; }
    function populate(base, batch) {
      dialog.textContent = '';
      var form = dialog.appendChild(bodyTemplate.cloneNode(true));
      function find(selector) { return form.querySelector(selector); }
      var mapping = batch && walkScreens(form, batch);
      if (mapping) base = mapping.first;
      find('h3').textContent = labels[moment] + ' \u00b7 ' + connector.name;
      var eventName = named(form, 'event');
      var action = named(form, 'action');
      var amp = named(form, 'amplitude_op');
      var account = connector.kind === 'app_account';
      var amplitude = connector.preset === 'amplitude';
      if (account) {
        remove(find('[data-l11-event]'));
        if (original && !batch && !actions[base.op]) {
          option(action, '', 'Choose an action');
          action.value = '';
        } else action.value = base.op || 'register';
      } else {
        remove(find('[data-l11-action]'));
        eventName.value = base.event;
      }
      if (amplitude) {
        amp.value = base.op || 'event';
        amp.addEventListener('change', function () {
          if (amp.value === 'identify' && !eventName.value.trim()) eventName.value = '$identify';
        });
      } else remove(find('[data-l11-amplitude]'));

      var readers = new Map();
      var addButton = find('[data-l11-add-field]');
      function addField(field) {
        var editor = fieldEditor(find('[data-l11-cell-fields]'), field, groupKeys, choices);
        readers.set(editor.row, { read: editor.read, originalName: field && field.name });
        addButton.disabled = readers.size >= 40;
        editor.row.querySelector('[data-l11-remove-field]').addEventListener('click', function () {
          readers.delete(editor.row);
          remove(editor.row);
          addButton.disabled = readers.size >= 40;
        });
      }
      base.fields.forEach(addField);
      addButton.addEventListener('click', function () { addField(); });
      var readRules = ruleEditor(form, moment, connector, base.rules);
      var walkButton = find('[data-l11-walk]');
      if (walk.length) walkButton.addEventListener('click', function () {
        var existing = cellsAt(access.get(), moment).filter(sameConnector);
        var defaults = walk.map(function (cell) {
          var index = existing.findIndex(function (old) {
            return old.event === cell.event && (old.op || 'event') === (cell.op || 'event');
          });
          var key = index < 0 ? crypto.randomUUID() : existing.splice(index, 1)[0].key;
          return Object.assign({}, cell, { connector_id: connector.id, key: key });
        });
        populate(defaults[0], defaults);
      });
      else remove(walkButton);
      if (batch) {
        var note = find('[data-l11-walk-note]');
        note.hidden = false;
        note.textContent = 'Saving replaces the mappings for ' + connector.name + ' at ' +
          labels[moment] + '. The walk uses ' + batch.map(function (cell) { return cellName(connector, cell); }).join(', ') + '.';
      }
      find('[data-l11-apply-cell]').addEventListener('click', function () {
        try {
          var event = account ? base.event : eventName.value;
          if (!account && (!event.trim() || event.length > 60)) throw new Error('Enter an event name of 1 to 60 characters.');
          var rules = readRules();
          var fields = [];
          var requiredNames = new Map();
          readers.forEach(function (reader) {
            var field = reader.read();
            fields.push(field);
            if (rules.require && rules.require.includes(reader.originalName)) {
              var names = requiredNames.get(reader.originalName) || [];
              names.push(field.name);
              requiredNames.set(reader.originalName, names);
            }
          });
          var issue = pixelFieldIssue(connector.kind, event, fields);
          if (issue) throw new Error(issue);
          if (rules.require) {
            rules.require = Array.from(new Set(rules.require.flatMap(function (name) {
              return (fields.some(function (f) { return f.name === name; }) ? [name] : []).concat(requiredNames.get(name) || []);
            })));
          }
          var cell = Object.assign({}, base, { event: event, fields: fields, rules: rules });
          if (account && action.value) {
            cell.op = action.value;
            if (cell.op !== 'register') delete rules.on_existing;
          }
          if (amplitude && (amp.value !== 'event' || base.op !== undefined)) cell.op = amp.value;
          var replacements = mapping ? mapping.complete(cell) : [cell];
          find('[data-l11-cell-status]').textContent = '';
          writeCells(moment, connector, batch ? sameConnector : sameCell, replacements, original && !batch);
        } catch (error) { find('[data-l11-cell-status]').textContent = error.message; }
      });
      var discard = find('[data-l11-remove-cell]');
      if (original && !batch) discard.addEventListener('click', function () { writeCells(moment, connector, sameCell, [], true); });
      else remove(discard);
      find('[data-l11-cancel-cell]').addEventListener('click', closeEditor);
    }
    var fresh = { key: crypto.randomUUID(), connector_id: connector.id, event: '', fields: [], rules: {} };
    if (connector.preset === 'amplitude') fresh.op = 'event';
    populate(original || fresh);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  grid.addEventListener('click', function (event) {
    var button = event.target.closest('button');
    if (!button) return;
    var moment = button.closest('tr').getAttribute('data-l11-moment');
    var id = button.closest('td').getAttribute('data-l11-connector');
    var key = button.getAttribute('data-l11-cell-key');
    var area = access.get();
    var connector = area.connectors.find(function (item) { return item.id === id; });
    if (connector) openCell(moment, connector, cellsAt(area, moment).find(function (cell) { return cell.key === key; }));
  });
  access.changed(renderGrid);
  renderGrid(access.get());
})();`;
