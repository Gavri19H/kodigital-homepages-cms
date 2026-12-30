import { SAVE_FETCH, SAVE_TIMEOUT } from "../../save-fetch";
import { confirmEs5 } from "../../studio/messages";
import { VALUE_NAME_SCRIPT } from "../value-names";
import { INLINE_PLAN } from "./inline-plan";
import { embedFn } from "../../embed-fn";
import { PIXEL_FIELDS, pixelFieldIssue, PRESETS } from "../../../../public/leadgen/dynamic/l11/shared/presets";
import { UNIT_CHOSEN_PREFIX } from "../../../../public/leadgen/dynamic/l2/shared/units-math";
import { DYN_MOMENTS } from "../../../../public/leadgen/dynamic/shared/moments";
import { PLAN_MOMENT_LABELS, V2_PLAN_MOMENT_LABELS } from "./moment-labels";
import { SPAN_TOKEN_RE } from "../../../../public/leadgen/dynamic/shared/variables";
import { jsonForScriptTag, L11_AREA_GLOBAL } from "./connectors-ui";
import { USUAL_CELLS } from "./usual-cells";
import { ACCOUNT_ACTIONS, EVENT_DETAILS, GROUP_LABELS, RULE_FLAGS } from "./plan-ui";

const fieldGroups = Object.fromEntries(Object.values(PRESETS).map(({ key, groups }) => [key, groups]));

function planScript(inline: boolean) {
  return String.raw`(function () {
  var panel = document.querySelector('[data-l11-connectors]');
  var grid = panel && panel.querySelector('[data-l11-grid]');
  var access = window[${JSON.stringify(L11_AREA_GLOBAL)}];
  if (!grid || !access) return;
  var moments = ${jsonForScriptTag(DYN_MOMENTS)};
  var labels = ${jsonForScriptTag(inline ? V2_PLAN_MOMENT_LABELS : PLAN_MOMENT_LABELS)};
  var fieldGroups = ${jsonForScriptTag(fieldGroups)};
  var pixelFields = ${jsonForScriptTag(PIXEL_FIELDS)};
  var pixelFieldIssue = ${embedFn(pixelFieldIssue)};
  var actions = ${jsonForScriptTag(ACCOUNT_ACTIONS)};
  var groups = ${jsonForScriptTag(GROUP_LABELS)};
  var flags = ${jsonForScriptTag(RULE_FLAGS)};
  var eventDetails = ${jsonForScriptTag(EVENT_DETAILS)};
  // The first change can format the picked variable; later changes transform its value.
  // "unit_label" carries the operator's spellings after a colon: "unit_label:lbs=lb".
  var spanFormats = { words: 'words', unit: 'unit_value', unit_label: 'unit_label' };
  var unitPrefix = ${JSON.stringify(UNIT_CHOSEN_PREFIX)};
  var usualCells = ${jsonForScriptTag(USUAL_CELLS)};
  var slotToken = ${SPAN_TOKEN_RE};
  var sectionData = JSON.parse(panel.querySelector('script[data-l11-sections]').textContent);
  var sections = sectionData.sections;
  var screens = new Map();
  sections.forEach(function (section) {
    if (!section.popup) screens.set(section.public_id, section.name);
  });
  var popups = new Map((sectionData.popups || []).map(function (popup) { return [popup.id, popup.name]; }));
  var answerNames = new Set(JSON.parse(panel.querySelector('script[data-l11-answers]').textContent));
  var partNames = JSON.parse(panel.querySelector('script[data-l11-part-names]').textContent);
  var hiddenAnswers = new Set(JSON.parse(panel.querySelector('script[data-l11-hidden-answers]').textContent));
  var quote = panel.getAttribute('data-quote-public-id');
  var dialog = panel.querySelector('dialog[data-l11-cell]');
  var bodyTemplate = dialog.querySelector('[data-l11-cell-body]').cloneNode(true);
  var fieldTemplate = panel.querySelector('[data-l11-field-template]');
  var fieldNumber = 0;
  var gridStatus = panel.querySelector('[data-l11-grid-status]');
  var answerWarning = panel.querySelector('[data-l11-answer-warning]');
  var showChoices = panel.querySelectorAll('[data-l11-show]');
  var onlySending = false;
  // A toggled row retains its full cell order in the editor until Save.
  var fullRows = new WeakMap();
  var catalog;
  var unitCatalog;

${inline ? String.raw`${INLINE_PLAN}
  var confirmStep = ${confirmEs5};
` : ""}  function append(parent, tag, text) {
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

  function cellsAt(area, moment, includeOff) {
    return area.plan.filter(function (row) { return row.moment === moment; })
      .flatMap(function (row) { return (includeOff && fullRows.get(row)) || row.cells; });
  }

  function cellName(connector, cell) {
    return connector.kind === 'app_account' ? actions[cell.op] || cell.event : cell.event;
  }

  function screenFilter(rules) {
    return (rules.screens || []).filter(function (id) { return !popups.has(id); });
  }

  function badgeLabels(rules, moment) {
    var badges = flags.filter(function (flag) { return rules[flag[0]]; }).map(function (flag) { return flag[2]; });
    if (rules.browser_only) badges.push('Browser only');
    if (rules.how_often === 'page') badges.push('Once per page');
    if (rules.how_often === 'session') badges.push('Once per visit');
    var filter = screenFilter(rules);
    if (filter.length === 1) badges.push(screens.get(filter[0]) || 'Custom (kept)');
    if (filter.length > 1) badges.push(filter.length + ' screens');
    if (isPopupMoment(moment) && rules.popups) {
      badges.push(rules.popups.length === 1 ? '1 pop-up' : rules.popups.length + ' pop-ups');
    }
    if (rules.parts && rules.parts.length) badges.push(rules.parts.length === 1 ? '1 part' : rules.parts.length + ' parts');
    if (rules.require && rules.require.length) badges.push('Requires ' + rules.require.join(', '));
    return badges;
  }

  // The answers a field reads, by the names in its variables.
  function answersRead(template, spans) {
    var names = [];
    template.replace(slotToken, function (token, key) {
      var span = Object.prototype.hasOwnProperty.call(spans, key) && spans[key];
      if (span && typeof span['var'] === 'string' && span['var'].indexOf('answer:') === 0) names.push(span['var'].slice(7));
      return token;
    });
    return names;
  }

  // A field that reads a hidden answer (R7-246), or one this funnel does not have (R6B-28), goes out without it.
  // A default text replaces it.
  function answerProblem(cell) {
    function fieldsReading(test) {
      return cell.fields.filter(function (field) {
        return 'template' in field.source && !(field.transforms || []).some(function (t) { return t && typeof t['default'] === 'string' && t['default'].trim(); }) &&
          answersRead(field.source.template, field.source.spans).some(test);
      }).map(function (field) { return field.name; });
    }
    function sentence(names, why) {
      var needed = names.filter(function (name) { return (cell.rules.require || []).includes(name); });
      if (needed.length) return 'Never sent. ' + needed.join(', ') + ': ' + why + '.';
      return names.length ? names.join(', ') + ': ' + why + '.' : '';
    }
    var missing = sentence(fieldsReading(function (name) { return !answerNames.has(name); }), 'no such question here');
    var hidden = cell.op === 'set_password' ? '' :
      sentence(fieldsReading(function (name) { return hiddenAnswers.has(name); }), 'hidden answers are never sent');
    return { missing: !!missing, text: [missing, hidden].filter(Boolean).join(' ') };
  }

  function cellCount(count) { return count + '${inline ? ' event' : ' cell'}' + (count === 1 ? '' : 's'); }

  function isPopupMoment(moment) { return moment.indexOf('popup_') === 0; }

  function gridToggle(header, axis, name, matches, area) {
    var active = 0;
    var held = 0;
    area.plan.forEach(function (row) {
      active += row.cells.filter(function (cell) { return matches(row, cell); }).length;
      var full = fullRows.get(row);
      if (full) held += full.filter(function (cell) { return !row.cells.includes(cell) && matches(row, cell); }).length;
    });
    function control(on, count) {
      var label = axis + (on ? ' on' : ' off');
      var input = append(header, 'input');
      input.className = 'btn btn-outline btn-sm';
      input.setAttribute('type', 'button');
      input.setAttribute('value', ${inline ? '' : String.raw`'\u25a3 ' + `}label);
      input.setAttribute('aria-label', label + ' \u00b7 ' + name);
      if (!count) input.setAttribute('title', 'No cells to restore. Use + to add a cell.');
      input.addEventListener('click', function () {
        if (!count) {
          gridStatus.textContent = ${inline ? "name + ' has no cells to restore. Use + to add one.'" : "'There are no cells to restore for ' + name + '. Use + to add a cell.'"};
          return;
        }
        ${inline ? `if (opened && save.cellUnsaved()) { gridStatus.textContent = 'Save or cancel the open event first.'; return; }
        if (on) applyToggle();
        else confirmStep({ title: 'Turn off ' + cellCount(count) + '?', body: name, confirm: 'Turn off', cancel: 'Cancel' }).then(function (yes) { if (yes) applyToggle(); });
        function applyToggle() {
        if (opened) closeEditor();` : "if (!on && !window.confirm('Turn off ' + cellCount(count) + ' for ' + name + '?')) return;"}
        var current = access.get();
        var plan = current.plan.map(function (row) {
          var full = fullRows.get(row) || row.cells;
          var cells = full.filter(function (cell) { return matches(row, cell) ? on : row.cells.includes(cell); });
          if (cells.length === row.cells.length) return row;
          var next = Object.assign({}, row, { cells: cells });
          if (cells.length < full.length) fullRows.set(next, full);
          return next;
        });
        access.set(Object.assign({}, current, { plan: plan }));
        gridStatus.textContent = cellCount(count) + (on ? ' restored' : ' turned off') + ' for ' + name + '.';
${inline ? String.raw`        }
` : ""}      });
    }
    if (active) control(false, active);
    if (held || !active) control(true, held);
  }

  // The usual events of a connection, without the answers this funnel does not have.
  function usualColumn(connector) {
    var plan = usualCells[connector.preset] || {};
    return Object.keys(plan).map(function (moment) {
      return { moment: moment, cells: plan[moment].map(function (cell) {
        return Object.assign({}, cell, { key: crypto.randomUUID(), connector_id: connector.id, fields: cell.fields.filter(function (field) {
          return !('template' in field.source) || answersRead(field.source.template, field.source.spans).every(function (name) { return answerNames.has(name); });
        }) });
      }).filter(function (cell) {
        return (cell.rules.require || []).every(function (name) { return cell.fields.some(function (field) { return field.name === name; }); });
      }) };
    }).filter(function (row) { return row.cells.length; });
  }

  function usualButton(header, connector) {
    var input = append(header, 'input');
    input.className = 'btn btn-outline btn-sm';
    input.setAttribute('type', 'button');
    input.setAttribute('value', '${inline ? 'Add usual events' : 'Add the usual events'}');
    input.setAttribute('aria-label', 'Add the usual events \u00b7 ' + connector.name);
    input.addEventListener('click', function () {
      var current = access.get();
      var plan = current.plan.slice();
      var count = 0;
      usualColumn(connector).forEach(function (added) {
        count += added.cells.length;
        var index = plan.findIndex(function (row) { return row.moment === added.moment; });
        if (index < 0) { plan.push(added); return; }
        var next = Object.assign({}, plan[index], { cells: plan[index].cells.concat(added.cells) });
        var full = fullRows.get(plan[index]);
        if (full) fullRows.set(next, full.concat(added.cells));
        plan[index] = next;
      });
      access.set(Object.assign({}, current, { plan: plan }));
      gridStatus.textContent = cellCount(count) + ' added for ' + connector.name + '. Check them, then choose Save.';
    });
  }

  function gridMark(parent, symbol, meaning) {
    var mark = append(parent, 'span', symbol + ' ');
    mark.setAttribute('role', 'img');
    mark.setAttribute('aria-label', meaning);
  }

  function renderGrid(area) {
    ${inline ? "var focused = dialog.contains(document.activeElement) && document.activeElement;\n    grid.style.setProperty('--columns', String(area.connectors.length + 1));\n    " : ""}var head = grid.querySelector('thead tr');
    head.textContent = '';
    append(head, 'th', 'Moment').setAttribute('scope', 'col');
    area.connectors.forEach(function (connector) {
      var header = append(head, 'th'${inline ? "" : ", connector.name"});
      header.setAttribute('scope', 'col');
      var controls = append(header, 'div');
      controls.className = 'table-actions';
${inline ? String.raw`      header.title = connector.name;
      append(controls, 'span', connector.name);
      controls = menu(controls, connector.name);
` : ""}      gridToggle(controls, 'Column', connector.name, function (row, cell) { return cell.connector_id === connector.id; }, area);
      var used = area.plan.some(function (row) {
        return (fullRows.get(row) || row.cells).some(function (cell) { return cell.connector_id === connector.id; });
      });
      if (!used && usualCells[connector.preset]) usualButton(controls, connector);
    });
    var body = grid.querySelector('tbody');
    var popupBody = grid.querySelector('[data-l11-popup-moments]');
    var following = grid.querySelector('[data-l11-following-moments]');
    body.textContent = '';
    popupBody.textContent = '';
    following.textContent = '';
    var groupTitle = append(append(popupBody, 'tr'), 'td');
    groupTitle.setAttribute('colspan', String(area.connectors.length + 1));
    append(groupTitle, 'strong', 'Pop-up moments').setAttribute('id', 'l11-popup-moments');
    popupBody.hidden = onlySending;
    var unanswered = 0;
    moments.forEach(function (moment) {
      if (isPopupMoment(moment)) body = popupBody;
      else if (body === popupBody) body = following;
      var row = append(body, 'tr');
      row.setAttribute('data-l11-moment', moment);
      var active = new Set(cellsAt(area, moment));
      row.hidden = onlySending && !active.size;
      if (body === popupBody && !row.hidden) popupBody.hidden = false;
      var header = append(row, 'th');
      header.setAttribute('scope', 'row');
      var heading = append(header, 'div');
      heading.className = 'table-actions';
      heading.style.alignItems = 'center';
${inline ? String.raw`      var options = menu(heading, labels[moment]);
` : ""}      gridToggle(${inline ? 'options' : 'heading'}, 'Row', labels[moment], function (row) { return row.moment === moment; }, area);
      append(heading, 'span', labels[moment]);
      var cells = cellsAt(area, moment, true);
      area.connectors.forEach(function (connector) {
        var td = append(row, 'td');
        td.setAttribute('data-l11-connector', connector.id);
        cells.forEach(function (cell) {
          if (cell.connector_id !== connector.id) return;
          var line = append(td, 'div');
          if (!active.has(cell)) {
            gridMark(line, '\u25cb', 'Off');
            append(line, 'span', cellName(connector, cell));
            return;
          }
          gridMark(line, '\u25cf', 'Sends');
          var button = append(line, 'button', cellName(connector, cell));
          button.className = 'btn btn-secondary btn-sm';
          button.setAttribute('type', 'button');
          button.setAttribute('data-l11-cell-key', cell.key);
          ${inline ? String.raw`var badges = badgeLabels(cell.rules, moment);
          button.title = [cellName(connector, cell)].concat(badges).join(' \u00b7 ');
          if (badges.length) append(line, 'span', 'when').className = 'plan-when';` : "badgeLabels(cell.rules, moment).forEach(function (text) { append(line, 'span', text).className = 'badge'; });"}
          var problem = answerProblem(cell);
          if (problem.missing) unanswered++;
          if (problem.text) append(line, 'p', problem.text).className = 'form-help';
        });
        if (!td.firstChild) gridMark(td, '\u2013', 'Not used by this connection');
        var add = append(td, 'button', '+');
        add.className = 'btn btn-outline btn-sm';
        add.setAttribute('type', 'button');
        add.setAttribute('aria-label', 'Add cell for ' + labels[moment] + ' and ' + connector.name);
      });
    });
${inline ? String.raw`    if (onlySending && !grid.querySelector('tr[data-l11-moment]:not([hidden])')) {
      var empty = append(append(following, 'tr'), 'td', 'No events are sending.');
      empty.colSpan = area.connectors.length + 1;
      empty.style.color = '#8A93A3';
    }
    placeEditor();
    if (focused) focused.focus({ preventScroll: true });
` : ""}    answerWarning.textContent = !unanswered ? '' : unanswered === 1
${inline ? `      ? '1 event has no answer to send'
      : unanswered + ' events have no answer to send';` : `      ? '1 event uses answers this funnel does not have. Open the marked cell and choose a question of this funnel.'
      : unanswered + ' events use answers this funnel does not have. Open the marked cells and choose questions of this funnel.';`}
  }

  showChoices.forEach(function (choice) {
    choice.addEventListener('click', function () {
      onlySending = choice.getAttribute('data-l11-show') === 'sending';
      showChoices.forEach(function (button) {
        button.setAttribute('aria-pressed', String(button === choice));
        button.className = button === choice ? 'lg-filter-pill active' : 'lg-filter-pill';
      });
      renderGrid(access.get());
    });
  });

  function closeEditor() {
${inline ? String.raw`    if (opened) {
      if (gridStatus.textContent === 'Save or cancel the open event first.') gridStatus.textContent = '';
      var line = dialog.closest('tr');
      line.previousElementSibling.hidden = opened.hideRow;
      line.parentNode.hidden = opened.hideGroup;
      line.remove();
      revealMoment(opened.moment, opened.connectorId);
      opened = null;
      save.cellChanged();
      dialog.textContent = '';
      dialog.removeAttribute('open');
    }
` : `    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');`}
  }

  // Edit only the chosen row, including when several rows share a moment.
  function writeCell(moment, connector, original, replacement) {
    var area = access.get();
    closeEditor();
    if (!area.connectors.some(function (item) { return item.id === connector.id; })) return;
    var plan = area.plan.slice();
    function sameCell(cell) { return original && cell.key === original.key && cell.connector_id === connector.id; }
    var position = plan.findIndex(function (row) {
      return row.moment === moment && (!original || row.cells.some(sameCell));
    });
    if (original && position < 0) return;
    var row = plan[position] || { moment: moment, cells: [] };
    if (original && JSON.stringify(row.cells.find(sameCell)) === JSON.stringify(replacement)) return;
    function edited(cells) {
      var next = cells.slice();
      var index = original ? next.findIndex(sameCell) : next.length;
      if (replacement) next.splice(index, original ? 1 : 0, replacement);
      else next.splice(index, 1);
      return next;
    }
    var next = Object.assign({}, row, { cells: edited(row.cells) });
    var full = fullRows.get(row);
    if (full) fullRows.set(next, edited(full));
    if (position < 0) plan.push(next);
    else if (next.cells.length || full) plan[position] = next;
    else plan.splice(position, 1);
    access.set(Object.assign({}, area, { plan: plan }));${inline ? "\n    revealMoment(moment, connector.id);" : ""}
  }

  ${inline ? SAVE_FETCH : ""}
  function readJson(url) {
    return ${inline ? "saveFetch" : "fetch"}(url).then(function (response) {
      if (!response.ok) throw new Error('Could not read the saved settings.');
      return response.json();
    });
  }

${inline ? VALUE_NAME_SCRIPT : ""}  function variableLabels(quoteId) {
    return readJson('/api/admin/leadgen/dyn/variables?quote_id=' + encodeURIComponent(quoteId || quote)).then(function (data) {
      var names = new Map();
      data.groups.forEach(function (group) {
        group.items.forEach(function (item) { names.set(item.id, ${inline ? "nameOf(item)" : "item.label"}); });
      });
      return names;
    });
  }

  // The unit names a visitor can choose come from the quote's Variables catalogue.
  function unitNames() {
    if (!unitCatalog) {
      unitCatalog = fetch('/api/admin/leadgen/dyn/l1/variables?quote_id=' + encodeURIComponent(quote)).then(function (response) {
        if (!response.ok) throw new Error();
        return response.json();
      }).then(function (data) {
        var lists = new Map();
        (data.ready || []).forEach(function (item) {
          if (item && typeof item.id === 'string' && item.id.indexOf(unitPrefix) === 0 && Array.isArray(item.choices)) {
            lists.set(item.id, item.choices.map(function (choice) { return String(choice.value); }));
          }
        });
        return lists;
      }).catch(function () { unitCatalog = undefined; return new Map(); });
    }
    return unitCatalog;
  }

  function formatId(format) { return typeof format === 'string' ? format.split(':')[0] : ''; }
  function formatWords(format) {
    var at = typeof format === 'string' ? format.indexOf(':') : -1;
    return at < 0 ? '' : format.slice(at + 1);
  }
  function planFormat(format) {
    var id = formatId(format);
    return id === 'words' || id === 'unit_value' || id === 'unit_label';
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
    ${inline ? "input.lgDynRestoredChips = preview;" : "button.addEventListener('click', clear);"}
    input.addEventListener('input', clear);
    if (!catalog) {
      catalog = variableLabels().catch(function (error) { catalog = undefined; throw error; });
    }
    catalog.then(function (names) {
      refs.forEach(function (ref) { append(preview, 'span', names.get(ref) || 'Unavailable variable').className = 'badge'; });
    }, function (error) {
      preview.textContent = error.message === '${SAVE_TIMEOUT}' ? error.message : 'Could not load. Retry.';
      preview.setAttribute('role', 'alert');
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
      if (format === 'words' || format === 'unit_value') spans[key].format = format;
      else if (formatId(format) === 'unit_label') {
        // Only a unit the visitor chose has unit names to spell.
        if (spans[key].var.indexOf(unitPrefix) === 0) spans[key].format = format;
        else if (planFormat(spans[key].format)) delete spans[key].format;
      } else if (format === 'none' && planFormat(spans[key].format)) delete spans[key].format;
      return token;
    });
    if (!picked) throw invalid();
    return { template: input.value, spans: spans };
  }

  function fieldEditor(parent, field, groupKeys, fieldChoices, details, rules, mayReadHidden) {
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
    var detail = named(row, 'event_detail');
    var group = named(row, 'group');
    var skip = named(row, 'skip_if_empty');
    var keep = named(row, 'existing_field');
    var stepsBox = find('[data-l11-changes]');
    var stepTemplate = stepsBox.querySelector('[data-l11-change-step]').cloneNode(true);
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
    } else if (source && 'event' in source) {
      mode.value = 'event';
    } else if (source) {
      option(mode, 'stored', 'Saved key \u00b7 ' + source.vault);
      mode.value = 'stored';
    }
    details.forEach(function (key) { option(detail, key, eventDetails[key]); });
    if (source && 'event' in source) {
      if (!details.includes(source.event)) option(detail, source.event, eventDetails[source.event] || source.event);
      detail.value = source.event;
    }

    var transforms = (field && field.transforms) || [];
    var savedChanges = transforms.map(function (t) { return typeof t === 'string' ? t : 'default'; });
    var supportedChanges = fieldChoices && ['none', 'words', 'lower', 'upper', 'trim', 'number', 'text', 'first_word', 'after_first_word'];
    var stepRows = [];
    function addStep(value, text) {
      var step = stepRows.length ? stepsBox.appendChild(stepTemplate.cloneNode(true)) : stepsBox.querySelector('[data-l11-change-step]');
      var select = named(step, 'change');
      select.querySelectorAll('option').forEach(function (item) {
        var later = stepRows.length && spanFormats[item.value];
        if (later || (supportedChanges && !supportedChanges.includes(item.value) && !savedChanges.includes(item.value))) remove(item);
      });
      var entry = { step: step, select: select, text: named(step, 'default_text') };
      if (stepRows.length) {
        var drop = append(step, 'button', 'Remove change');
        drop.className = 'btn btn-outline btn-sm';
        drop.setAttribute('type', 'button');
        drop.addEventListener('click', function () {
          stepRows.splice(stepRows.indexOf(entry), 1);
          remove(step);
        });
      }
      select.value = value;
      if (text !== undefined) entry.text.value = text;
      select.addEventListener('change', showSource);
      stepRows.push(entry);
      return entry;
    }
    var spanFormat = source && source.spans && ['words', 'unit_value', 'unit_label'].find(function (format) {
      return Object.values(source.spans).some(function (span) { return formatId(span.format) === format; });
    });
    var savedUnitFormat = spanFormat === 'unit_label' ? Object.values(source.spans).find(function (span) {
      return formatId(span.format) === 'unit_label';
    }).format : '';
    if (spanFormat) addStep(spanFormat === 'words' ? 'words' : spanFormat === 'unit_value' ? 'unit' : 'unit_label');
    transforms.forEach(function (t) { addStep(typeof t === 'string' ? t : 'default', typeof t === 'string' ? undefined : t.default); });
    if (!stepRows.length) addStep('none');
    function readSteps() {
      return stepRows.map(function (entry) { return { c: entry.select.value, d: entry.select.value === 'default' ? entry.text.value : '' }; });
    }
    var initialSteps = JSON.stringify(readSteps());
    var unitBox = find('[data-l11-unit-words]');
    var unitFill = 0;
    function unitRefs() {
      var spans;
      try { spans = JSON.parse(variable.getAttribute('data-dyn-spans')) || {}; } catch (error) { spans = {}; }
      var refs = [];
      variable.value.replace(slotToken, function (token, key) {
        var span = Object.prototype.hasOwnProperty.call(spans, key) && spans[key];
        if (span && typeof span.var === 'string' && span.var.indexOf(unitPrefix) === 0 && refs.indexOf(span.var) < 0) refs.push(span.var);
        return token;
      });
      return refs;
    }
    function savedSpelling(name) {
      var spelled = name;
      formatWords(savedUnitFormat).split('/').forEach(function (pair) {
        if (pair.indexOf(name + '=') === 0) spelled = pair.slice(name.length + 1);
      });
      return spelled;
    }
    // One "Write <unit> as" box per unit name; the operator's spellings replace the names.
    function showSpellings() {
      var on = mode.value === 'variable' && stepRows[0].select.value === 'unit_label';
      unitBox.hidden = !on;
      if (!on) {
        unitFill++;
        unitBox.textContent = '';
        unitBox.removeAttribute('data-l11-refs');
        return;
      }
      var refs = unitRefs();
      var key = refs.join(' ');
      if (unitBox.getAttribute('data-l11-refs') === key) return;
      unitBox.setAttribute('data-l11-refs', key);
      var fill = ++unitFill;
      unitNames().then(function (lists) {
        if (fill !== unitFill) return;
        var typed = {};
        Array.from(unitBox.querySelectorAll('[data-l11-unit]')).forEach(function (input) {
          typed[input.getAttribute('data-l11-unit')] = input.value;
        });
        unitBox.textContent = '';
        var names = [];
        refs.forEach(function (ref) {
          (lists.get(ref) || []).forEach(function (name) { if (names.indexOf(name) < 0) names.push(name); });
        });
        if (!names.length) append(unitBox, 'p', 'Could not load the unit names. Saved spellings are kept.').className = 'form-help';
        names.forEach(function (name) {
          var label = append(unitBox, 'label', 'Write ' + name + ' as ');
          label.className = 'form-label';
          var input = append(label, 'input');
          input.className = 'form-input';
          input.setAttribute('type', 'text');
          input.setAttribute('maxlength', '20');
          input.setAttribute('data-l11-unit', name);
          ${inline ? 'input.defaultValue = savedSpelling(name);\n          ' : ''}input.value = Object.prototype.hasOwnProperty.call(typed, name) ? typed[name] : savedSpelling(name);
        });
      });
    }
    function unitLabelFormat() {
      var inputs = Array.from(unitBox.querySelectorAll('[data-l11-unit]'));
      // Unit names still loading keep the saved spellings.
      if (!inputs.length) return savedUnitFormat || 'unit_label';
      var pairs = [];
      inputs.forEach(function (input) {
        var name = input.getAttribute('data-l11-unit');
        var spelled = input.value.replace(/[\/=]/g, '').trim();
        if (spelled && spelled !== name && !/[\/=]/.test(name)) pairs.push(name + '=' + spelled);
      });
      return pairs.length ? 'unit_label:' + pairs.join('/') : 'unit_label';
    }
    var hiddenNote = append(find('[data-l11-variable]'), 'p', '${inline ? 'Always empty.' : 'Always empty: a hidden-typing answer can only be used to set an app account password.'} Choose another answer.');
    hiddenNote.className = 'form-help';
    hiddenNote.setAttribute('data-l11-hidden-answer', '');
    function readsHidden() {
      var spans;
      try { spans = JSON.parse(variable.getAttribute('data-dyn-spans')) || {}; } catch (error) { spans = {}; }
      return answersRead(variable.value, spans).some(function (name) { return hiddenAnswers.has(name); });
    }
    function showSource() {
      hiddenNote.hidden = mayReadHidden() || !readsHidden();
      if (mayReadHidden()) picker.setAttribute('data-dyn-var-hidden-answers', '');
      else picker.removeAttribute('data-dyn-var-hidden-answers');
      find('[data-l11-variable]').hidden = mode.value !== 'variable';
      find('[data-l11-fixed]').hidden = mode.value !== 'fixed';
      find('[data-l11-event-detail]').hidden = mode.value !== 'event';
      var first = stepRows[0].select;
      Object.keys(spanFormats).forEach(function (key) {
        var item = first.querySelector('option[value="' + key + '"]');
        if (!item) return;
        item.disabled = mode.value !== 'variable' || (key === 'unit_label' && !unitRefs().length);
        if (item.disabled && first.value === key) first.value = 'none';
      });
      stepRows.forEach(function (entry) {
        entry.step.querySelector('[data-l11-default]').hidden = entry.select.value !== 'default';
      });
      showSpellings();
    }
    showSource();
    mode.addEventListener('change', showSource);
    variable.addEventListener('input', showSource);
    find('[data-l11-add-change]').addEventListener('click', function () { addStep('none'); showSource(); });
    skip.checked = !!(field && rules.require && rules.require.includes(field.name));
    keep.checked = !!(field && rules.existing_fields && rules.existing_fields.includes(field.name));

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
      var steps = readSteps();
      var changed = JSON.stringify(steps) !== initialSteps;
      var format = steps[0].c === 'unit_label' ? unitLabelFormat() : spanFormats[steps[0].c];
      var spelled = steps[0].c === 'unit_label' && format !== savedUnitFormat;
      if (mode.value === 'variable') {
        result.source = readPicked(variable, picked || changed || spelled ? format || (changed ? 'none' : undefined) : undefined);
      }
      if (mode.value === 'fixed') result.source = source && 'const' in source && String(source['const']) === fixed.value
        ? source : { 'const': fixed.value };
      if (mode.value === 'event') result.source = source && source.event === detail.value ? source : { event: detail.value };
      // Only event fields can keep an omitted group in the saved plan.
      if (groupKeys.length && (!field || field.group !== undefined || group.value !== 'event')) result.group = group.value;
      if (changed) {
        var list = steps.filter(function (step) { return step.c !== 'none' && !spanFormats[step.c]; })
          .map(function (step) { return step.c === 'default' ? { default: step.d } : step.c; });
        if (list.length) result.transforms = list;
        else delete result.transforms;
      }
      return result;
    }
    function flags() { return { skip: skip.checked, existing: keep.checked }; }
    return { row: row, read: read, flags: flags, refresh: showSource, keepLabel: find('[data-l11-existing-field]') };
  }

  function selected(select) {
    return Array.from(select.querySelectorAll('option')).filter(function (item) { return item.selected; })
      .map(function (item) { return item.value; });
  }

  // A picker shows membership. A saved filter may repeat a value or use a different order.
  function sameSelection(saved, picked) {
    if (!saved) return false;
    var values = new Set(picked);
    return values.size === new Set(saved).size && saved.every(function (id) { return values.has(id); });
  }

  function saveFilter(result, key, select) {
    var ids = selected(select);
    var saved = result[key];
    if (sameSelection(saved, ids)) return;
    if (saved || ids.length) result[key] = ids;
  }

  function fillFilter(select, choices, saved, keepMissing) {
    select.textContent = '';
    choices.forEach(function (label, id) { option(select, id, label).selected = saved.includes(id); });
    // Preserve an existing rule if a screen or part has since been removed.
    if (keepMissing) saved.forEach(function (id) {
      if (!choices.has(id)) option(select, id, 'Custom (kept) \u00b7 ' + id).selected = true;
    });
  }

  function popupFilter(form, saved) {
    var box = form.querySelector('[data-l11-popup-choices]');
    var status = form.querySelector('[data-l11-popup-status]');
    var picked = saved;
    function refresh() {
      box.querySelectorAll('button').forEach(function (button) {
        var id = button.getAttribute('data-l11-popup');
        var active = id ? picked && picked.indexOf(id) !== -1 : !picked;
        button.className = 'lg-filter-pill' + (active ? ' active' : '');
        button.setAttribute('aria-pressed', active ? 'true' : 'false');
        button.disabled = !!id && !popups.has(id) && !active;${inline ? String.raw`
        if (button.switchInput) {
          button.switchInput.checked = !!active;
          button.switchInput.disabled = button.disabled;
        }` : ""}
      });
      status.textContent = picked && !picked.length ? 'Custom (kept) \u00b7 No pop-ups selected' : '';
    }
    function chip(id, label) {
      var button = append(box, 'button', label);
      button.setAttribute('type', 'button');
      button.setAttribute('data-l11-popup', id);
      button.addEventListener('click', function () {
        if (!id) picked = undefined;
        else if (picked && picked.indexOf(id) !== -1) {
          picked = picked.filter(function (value) { return value !== id; });
          if (!picked.length) picked = undefined;
        } else picked = (picked || []).concat(id);
        refresh();
      });
    }
    chip('', 'Any pop-up');
    popups.forEach(function (label, id) { chip(id, label); });
    new Set(picked || []).forEach(function (id) {
      if (!popups.has(id)) chip(id, 'Custom (kept) \u00b7 ' + id);
    });
    refresh();
    return function (result) {
      if (picked === saved) return;
      if (picked) result.popups = picked;
      else delete result.popups;
    };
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
    var kept = screenFilter(rules);
    fillFilter(screen, screens, kept, true);
    var initialScreens = selected(screen);
    if (rules.screens && kept.length < rules.screens.length) {
      append(screen.parentNode, 'span', 'Custom (kept) \u00b7 ${inline ? 'Choose a screen to replace it.' : 'Change the screen selection to replace the saved pop-up reference.'}').className = 'form-help';
    }
    var part = named(form, 'parts');
    var readPopups;
    if (isPopupMoment(moment)) readPopups = popupFilter(form, rules.popups);
    else remove(form.querySelector('[data-l11-popups]'));
    function fillParts(ids, keepMissing) {
      var filter = selected(screen);
      var choices = new Map();
      sections.forEach(function (section) {
        if (!filter.length || filter.includes(section.public_id)) section.parts.forEach(function (p) {
          // The rule holds the part id alone, so an id on several shown screens lists each name once.
          var name = partNames[section.public_id][p.id], names = choices.get(p.id) || [];
          choices.set(p.id, names.indexOf(name) < 0 ? names.concat(name) : names);
        });
      });
      choices.forEach(function (names, id) {
        choices.set(id, names.slice(0, 2).join(' / ') + (names.length > 2 ? ' / and ' + (names.length - 2) + ' more' : ''));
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
      if (JSON.stringify(selected(screen)) !== JSON.stringify(initialScreens)) saveFilter(result, 'screens', screen);
      if (readPopups) readPopups(result);
      if (moment === 'part_seen') saveFilter(result, 'parts', part);
      return result;
    };
  }

  function openCell(moment, connector, original${inline ? ", refusal" : ""}) {
${inline ? String.raw`    if (opened && save.cellUnsaved()) {
      gridStatus.textContent = 'Save or cancel the open event first.';
      revealEditor();
      return;
    }
    closeEditor();
` : ""}    var choices = pixelFields[connector.kind];
    var groupKeys = connector.kind === 'facebook' ? fieldGroups.facebook_server : (!choices && fieldGroups[connector.preset] || []);
    // Browser deliveries can read only some event details.
    var serverLeg = connector.kind === 'web' || (connector.kind === 'facebook' && connector.facebook && connector.facebook.server);
    var details = Object.keys(eventDetails).filter(function (key) {
      if (connector.kind === 'app_account') return key !== 'client_ip';
      return serverLeg || ['event_id', 'ts_ms', 'page_url'].includes(key);
    });
    var base = original || { key: crypto.randomUUID(), connector_id: connector.id, event: '', fields: [], rules: {} };
    if (!original && connector.preset === 'amplitude') base.op = 'event';
    dialog.textContent = '';
    var form = dialog.appendChild(bodyTemplate.cloneNode(true));
    function find(selector) { return form.querySelector(selector); }
    find('h3').textContent = labels[moment] + ' \u00b7 ' + connector.name;
    var eventName = named(form, 'event');
    var action = named(form, 'action');
    var amp = named(form, 'amplitude_op');
    var account = connector.kind === 'app_account';
    var amplitude = connector.preset === 'amplitude';
    if (account) {
      remove(find('[data-l11-event]'));
      if (hiddenAnswers.size && (moment !== 'button_tapped' ||
          !sections.some(function (section) { return section.passwordPart; }))) {
        var password = action.querySelector('option[value="set_password"]');
        if (password) password.disabled = true;
      }
      if (original && !actions[base.op]) {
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
    var syncExisting = function () {};
    function addField(field) {
      var editor = fieldEditor(find('[data-l11-cell-fields]'), field, groupKeys, choices, details, base.rules,
        function () { return account && action.value === 'set_password'; });
${inline ? String.raw`      shapeField(editor.row);
` : ""}      readers.set(editor.row, { read: editor.read, flags: editor.flags, refresh: editor.refresh, keepLabel: editor.keepLabel, originalName: field && field.name });
      syncExisting();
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
    var existingBox = find('[data-l11-existing]');
    var existing = named(form, 'existing_accounts');
    var newOnly = named(form, 'new_accounts_only');
    var initialExisting = base.rules.new_accounts_only ? 'none' : base.rules.existing_fields ? 'only' : 'all';
    function profileCell() { return account && action.value === 'profile'; }
    if (account) {
      existing.value = initialExisting;
      syncExisting = function () {
        var profile = profileCell();
        existingBox.hidden = !profile;
        newOnly.closest('label').hidden = profile;
        if (profile) newOnly.checked = existing.value === 'none';
        readers.forEach(function (reader) { reader.keepLabel.hidden = !(profile && existing.value === 'only'); });
      };
      action.addEventListener('change', syncExisting);
      action.addEventListener('change', function () { readers.forEach(function (reader) { reader.refresh(); }); });
      existing.addEventListener('change', syncExisting);
      syncExisting();
    } else remove(existingBox);
    // Everything that still stops Save cell, in the order it is shown.
    function readDraft() {
      var draft = { event: account ? base.event : eventName.value, fields: [], entries: [], problems: [] };
      function problem(kind, message) { draft.problems.push({ kind: kind, message: message }); }
      if (!account && (!draft.event.trim() || draft.event.length > 60)) problem('event', 'Enter an event name of 1 to 60 characters.');
      readers.forEach(function (reader) {
        try {
          var field = reader.read();
          draft.fields.push(field);
          draft.entries.push({ originalName: reader.originalName, name: field.name, flags: reader.flags() });
        } catch (error) { problem('field', error.message); }
      });
      var issue = pixelFieldIssue(connector.kind, draft.event, draft.fields);
      if (issue) problem('missing', issue);
      return draft;
    }
    var shown;
${inline ? String.raw`    // A refusal that no field owns stands at the part it is about.
    function placeRefusal(line, problem) {
      var box = (problem.code === 'invalid_frequency' ? find('[name=how_often]').closest('label') :
        problem.code === 'invalid_action' ? find('[data-l11-action]:not([hidden]),[data-l11-amplitude]:not([hidden])') :
        find('[data-l11-cell-fields]').closest('fieldset'));
      if (!box) return;
      if (box.tagName === 'LABEL') box.after(line);
      else box.appendChild(line);
      for (var parent = line.parentElement; parent && parent !== form; parent = parent.parentElement) {
        if (parent.tagName === 'DETAILS') parent.open = true;
      }
    }
` : ""}    function showProblem(problem) {
      shown = problem;
${inline ? String.raw`      var line = find('[data-l11-cell-status]');
      if (problem && problem.kind === 'server') placeRefusal(line, problem);
      else if (problem && problem.kind === 'event') {
        var label = eventName.closest('label');
        if (!label.parentNode.classList.contains('plan-event')) {
          var box = document.createElement('div');
          box.className = 'plan-event';
          label.before(box);
          box.appendChild(label);
        }
        label.after(line);
      }
      else if (line.parentNode !== form) form.querySelector('.table-actions').before(line);
` : ""}      find('[data-l11-cell-status]').textContent = problem ? problem.message : '';
    }
${inline ? String.raw`    // Each refused field has its own note, until that field is changed. Gives the first place to look at.
    function showRefused(refused) {
      var first;
      var said = [];
      refused.forEach(function (problem) {
        var row = form.querySelectorAll('[data-l11-cell-field]')[problem.index];
        if (!row) {
          if (said.indexOf(problem.message) !== -1) return;
          said.push(problem.message);
          if (shown) {
            // A further reason has its own line, which goes away with the first one.
            var further = document.createElement('p');
            further.setAttribute('role', 'alert');
            further.textContent = problem.message;
            form.querySelector('.table-actions').before(further);
            placeRefusal(further, problem);
            ['input', 'change', 'click'].forEach(function (type) {
              form.addEventListener(type, function () { further.remove(); }, { once: true });
            });
            return;
          }
          showProblem(problem);
          first = first || find('[data-l11-cell-status]');
          return;
        }
        var box = problem.named && named(row, 'field_name');
        var line = document.createElement('p');
        line.id = 'l11-field-line-' + problem.index;
        line.setAttribute('role', 'alert');
        line.textContent = problem.message;
        line.style.cssText = 'grid-column:1/-1;margin:4px 0 0';
        if (box) {
          var place = document.createElement('div');
          box.closest('label').before(place);
          place.append(box.closest('label'), line);
          box.style.borderColor = '#C0392B';
          box.setAttribute('aria-invalid', 'true');
          box.setAttribute('aria-describedby', line.id);
        } else row.appendChild(line);
        (box ? ['input', 'change'] : ['input', 'change', 'click']).forEach(function (type) {
          (box || row).addEventListener(type, function () {
            line.remove();
            if (!box) return;
            box.style.borderColor = '';
            box.removeAttribute('aria-invalid');
            box.removeAttribute('aria-describedby');
          });
        });
        first = first || box || line;
      });
      return first;
    }
` : ""}    // R7-336: a shown reason goes away once it no longer holds. A new one waits for Save cell.
    ['input', 'change', 'click'].forEach(function (type) {
      form.addEventListener(type, function () {
        if (!shown) return;
        var next = readDraft().problems.find(function (problem) {
          return problem.kind === shown.kind && (problem.kind === 'missing' || problem.message === shown.message);
        });
        if (!next || next.message !== shown.message) showProblem(next);
      });
    });
    find('[data-l11-apply-cell]').addEventListener('click', function () {
      try {
        var draft = readDraft();
        showProblem(draft.problems[0]);
        if (shown) return;
        var event = draft.event;
        var rules = readRules();
        var fields = draft.fields;
        var entries = draft.entries;
        // Saved order first (following renamed fields), then newly ticked fields.
        function ticked(saved, key) {
          var names = [];
          (saved || []).forEach(function (name) {
            entries.forEach(function (entry) { if (entry.flags[key] && entry.originalName === name) names.push(entry.name); });
          });
          entries.forEach(function (entry) { if (entry.flags[key]) names.push(entry.name); });
          return sameSelection(saved, names) ? saved : Array.from(new Set(names));
        }
        var required = ticked(rules.require, 'skip');
        if (required.length || rules.require) rules.require = required;
        if (profileCell() && (existing.value === 'only' || (existing.value === initialExisting && rules.existing_fields))) {
          rules.existing_fields = ticked(rules.existing_fields, 'existing');
        } else delete rules.existing_fields;
        var cell = Object.assign({}, base, { event: event, fields: fields, rules: rules });
        if (account && action.value) {
          cell.op = action.value;
          if (cell.op !== 'register') delete rules.on_existing;
        }
        if (amplitude && (amp.value !== 'event' || base.op !== undefined)) cell.op = amp.value;
        writeCell(moment, connector, original, cell);
      } catch (error) { find('[data-l11-cell-status]').textContent = error.message; }
    });
    var discard = find('[data-l11-remove-cell]');
    if (original) discard.addEventListener('click', function () { writeCell(moment, connector, original); });
    else remove(discard);
    find('[data-l11-cancel-cell]').addEventListener('click', closeEditor);
${inline ? String.raw`    shapeForm(form);
    opened = { connectorId: connector.id, moment: moment, start: snapshot(form) };
    dialog.setAttribute('open', '');
    placeEditor();
    var refused = refusal && showRefused(refusal);
    revealEditor();
    if (refused) {
      if (refused.matches('input,select')) refused.focus({ preventScroll: true });
      // The variables' names are drawn after this and make the rows higher.
      requestAnimationFrame(function () { refused.scrollIntoView({ block: 'center' }); });
    }
    return true;
` : `    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');`}
  }

  function setupCopy() {
    var copy = panel.querySelector('dialog[data-l11-copy]');
    var sourceSelect = named(copy, 'source_quote');
    var body = copy.querySelector('[data-l11-copy-cells]');
    var apply = copy.querySelector('[data-l11-apply-copy]');
    var status = copy.querySelector('[data-l11-copy-status]');
    function copyMessage(text, refused) {
      status.setAttribute('role', refused ? 'alert' : 'status');
      status.textContent = text;
    }
    var generation = 0;
    var commit;
    function reset() {
      generation++;
      commit = undefined;
      body.textContent = '';
${inline ? String.raw`      resetCopy();
` : ""}      copyMessage('');
      apply.textContent = '${inline ? 'Copy' : 'Copy cells'}';
      apply.disabled = true;
      return generation;
    }
    function close() {
      reset();
      if (typeof copy.close === 'function') copy.close();
      else copy.removeAttribute('open');
    }
    copy.querySelector('[data-l11-cancel-copy]').addEventListener('click', close);
    copy.addEventListener('cancel', function (event) { event.preventDefault(); close(); });
    apply.addEventListener('click', function () { if (commit && !apply.disabled) commit(); });

    function preview(proposal, sourcePopups, url, current) {
      var target = proposal.target;
      var connectors = access.get().connectors;
      ${inline ? String.raw`var stored = save.storedConnections();
      connectors = stored.filter(function (old) {
        return connectors.some(function (item) { return item.id === old.id && item.kind === old.kind; });
      });` : ""}
      var controls = new Map();
      var rows = [];
      var revision = 0;
      var additions;

      function choices(need, connector) {
        if (need.kind === 'screen') return target.screens.filter(function (s) { return screens.has(s.id); });
        if (need.kind === 'part') return target.parts;
        if (need.kind === 'question') return target.questions.map(function (q) { return { id: 'answer:' + q.key, label: q.label }; });
        if (need.kind === 'connection') return connectors.filter(function (item) {
          return item.kind === connector.kind;
        }).map(function (item) { return { id: item.id, label: item.name }; });
        return target.variables.filter(function (v) { return v.id.split(':')[0] === need.ref.split(':')[0]; });
      }

      function picker(need, connector${inline ? '' : ', parent'}) {
        if (need.kind === 'variable' && need.ref.indexOf('ready:') === 0 && need.preselected) return;
        var key = need.kind + '/' + need.ref;
        var label = need.kind === 'screen' && sourcePopups.has(need.ref) ? 'Saved pop-up reference \u00b7 choose a screen' :
          need.kind.charAt(0).toUpperCase() + need.kind.slice(1) + ' \u00b7 ' + need.label;
        var select = controls.get(key);
        if (!select) {
${inline ? String.raw`          var name = copyName(need, sourcePopups.has(need.ref));
          label = need.kind.charAt(0).toUpperCase() + need.kind.slice(1) + ' \u00b7 ' + name;
          select = copyMatch(need.kind, name);
` : String.raw`          var caption = append(parent, 'label', label);
          caption.className = 'form-label';
          select = append(caption, 'select');
`}          select.className = 'form-select';
          select.setAttribute('id', 'l11-copy-match-' + controls.size);
          select.setAttribute('aria-label', label);
          select.setAttribute('data-l11-match', need.kind);
          select.setAttribute('data-l11-source-ref', need.ref);
          option(select, '', 'Choose a ' + need.kind);
          var preselected = need.preselected && (need.kind === 'question' ? 'answer:' : '') + need.preselected;
          choices(need, connector).forEach(function (item) {
            option(select, item.id, item.label);
            if (item.id === preselected) select.value = item.id;
          });
          controls.set(key, select);
          select.addEventListener('change', refresh);
${inline ? String.raw`        }
` : String.raw`        } else {
          var link = append(append(parent, 'div'), 'a');
          link.setAttribute('href', '#' + select.id);
          function showMatch() {
            var chosen = Array.from(select.querySelectorAll('option')).find(function (item) { return item.value === select.value; });
            link.textContent = label + ' \u2192 ' + (chosen ? chosen.textContent : 'Choose a ' + need.kind);
          }
          select.addEventListener('change', showMatch);
          showMatch();
        }
`}        return select;
      }

      proposal.cells.forEach(function (cell) {
        var line = append(body, 'tr');
${inline ? String.raw`        copyCells(line, [labels[cell.moment], cell.connector.name, cellName(cell.connector, cell),
          cell.needs.filter(function (need) { return need.kind === 'screen'; }).map(function (need) {
            return copyName(need, sourcePopups.has(need.ref));
          }).join(', ') || 'Any']);
` : String.raw`        append(line, 'td', labels[cell.moment]);
        append(line, 'td', cell.connector.name);
        append(line, 'td', cellName(cell.connector, cell));
        var parent = append(line, 'td');
        if (!cell.needs.some(function (need) { return need.kind === 'screen'; })) append(parent, 'span', 'Any screen');
`}        var picks = cell.needs.map(function (need) { return picker(need, cell.connector${inline ? '' : ', parent'}); }).filter(Boolean);
        rows.push({ cell: cell, picks: picks, issue: append(${inline ? "line, 'td'" : "parent, 'span'"}) });
      });
${inline ? String.raw`      copyTable.hidden = !rows.length;
` : String.raw`      apply.textContent = 'Copy ' + (rows.length === 1 ? 'this cell' : 'these ' + cellCount(rows.length));
`}
      function refresh() {
        var version = ++revision;
        additions = undefined;
        apply.disabled = true;
        rows.forEach(function (row) { row.issue.textContent = ''; });
        var pending = rows.filter(function (row) {
          return row.picks.some(function (pick) { return !pick.value; });
        }).length;
        if (pending || !rows.length) {
          ${inline ? String.raw`copyMessage(pending ? 'Choose the matches.' : 'No events to copy.');` : String.raw`copyMessage(pending ? 'Choose the missing matches for ' + cellCount(pending) + '.' : 'This saved funnel has no event cells.');`}
          return;
        }
        var matches = Object.create(null);
        controls.forEach(function (select) {
          var kind = select.getAttribute('data-l11-match');
          if (!matches[kind]) matches[kind] = Object.create(null);
          matches[kind][select.getAttribute('data-l11-source-ref')] = select.value;
        });
        copyMessage('${inline ? 'Checking' : 'Checking the matched cells'}\u2026');
        fetch(url + '/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ matches: matches }) }).then(function (response) {
          if (!response.ok) throw new Error('Could not check the matches. Choose the saved funnel again to retry.');
          return response.json();
        }).then(function (result) {
          if (current !== generation || version !== revision) return;
          if (result.unmatched.length) {
            result.unmatched.forEach(function (entry) {
              var row = rows.find(function (r) { return r.cell.key === entry.cell.key && r.cell.moment === entry.cell.moment && r.cell.connector.id === entry.cell.connector.id; });
              if (row) row.issue.textContent = entry.issues ? entry.issues.map(function (i) { return i.message; }).join(' ') :
                entry.needs.map(function (need) { return 'Choose a ' + need.kind + ' for ' + need.label + '.'; }).join(' ');
            });
            copyMessage('Review the unmatched ' + cellCount(result.unmatched.length) + ' before copying.');
            return;
          }
          var checked = result.plan.flatMap(function (row) { return row.cells.map(function (cell) {
            return { moment: row.moment, cell: cell };
          }); });
          if (checked.length !== rows.length || rows.some(function (row, i) {
            var received = checked[i];
            var screenIds = row.cell.needs.filter(function (n) { return n.kind === 'screen'; }).map(function (n) { return matches.screen[n.ref]; });
            var mapped = received.cell.rules.screens || [];
            return received.moment !== row.cell.moment || received.cell.event !== row.cell.event || received.cell.op !== row.cell.op ||
              received.cell.connector_id !== matches.connection[row.cell.connector.id] ||
              mapped.some(function (id) { return screenIds.indexOf(id) < 0; }) || screenIds.some(function (id) { return mapped.indexOf(id) < 0; });
          })) {
            copyMessage('The source plan changed. Choose the saved funnel again to review its cells.', true);
            return;
          }
          additions = result.plan;
          apply.disabled = false;
          ${inline ? String.raw`copyMessage(rows.length + (rows.length === 1 ? ' event' : ' events') + ' will be added.');` : String.raw`copyMessage(cellCount(rows.length) + ' will be added to this funnel.');`}
        }).catch(function (error) {
          if (current === generation && version === revision) copyMessage('${inline ? 'Could not check matches. Try again.' : ''}' || error.message, true);
        });
      }
      refresh();
      commit = function () {
        var area = access.get();
        if (!additions) return;
        if (area.connectors !== connectors) {
          loadSource();
          return;
        }
        access.set(Object.assign({}, area, { plan: area.plan.concat(additions) }));
        gridStatus.textContent = 'Added ' + cellCount(rows.length) + ' to the draft.';
        close();
      };
    }

    function loadSource() {
      var current = reset();
      if (!sourceSelect.value) return;
      var url = '/api/admin/leadgen/dyn/l11/quotes/' + encodeURIComponent(quote) + '/connectors/copy-from/' + encodeURIComponent(sourceSelect.value);
      copyMessage('Loading event plan\u2026');
      Promise.all([readJson(url), readJson('/api/admin/leadgen/dyn/screens?quote_id=' + encodeURIComponent(sourceSelect.value))])
        .then(function (data) {
          if (current !== generation) return;
          var ids = new Set(data[1].screens.filter(function (s) { return s.popup; }).map(function (s) { return s.id; }));
          preview(data[0], ids, url, current);
        }).catch(function () {
          if (current === generation) {
            sourceSelect.value = '';
            copyMessage('Could not load this event plan. Choose the saved funnel again to retry.', true);
          }
        });
    }
    sourceSelect.addEventListener('change', loadSource);
    panel.querySelector('[data-l11-open-copy]').addEventListener('click', function () {
      var current = reset();
      sourceSelect.textContent = '';
      option(sourceSelect, '', 'Choose a saved funnel');
      sourceSelect.value = '';
      sourceSelect.disabled = true;
      copyMessage('Loading saved funnels\u2026');
      if (typeof copy.showModal === 'function') copy.showModal();
      else copy.setAttribute('open', '');
      function loadPage(page) {
        return readJson('/api/admin/leadgen/quotes?page_size=100&page=' + page).then(function (data) {
          if (current !== generation) return;
          data.items.forEach(function (item) {
            if (item.public_id !== quote) option(sourceSelect, item.public_id, item.quote_name);
          });
          if (data.paging.has_next) return loadPage(page + 1);
          sourceSelect.disabled = false;
          copyMessage(sourceSelect.querySelectorAll('option').length > 1 ? '' : 'There are no other saved funnels.');
        });
      }
      loadPage(1).catch(function () {
        if (current === generation) copyMessage('Could not load saved funnels. Close and reopen to retry.', true);
      });
    });
  }

  setupCopy();
  grid.addEventListener('click', function (event) {
${inline ? "    // The second press of a double-click on Copy lands here once the window has closed.\n    if (event.detail > 1) return;\n" : ""}    var button = event.target.closest('button');
    if (!button${inline ? " || !button.closest('td[data-l11-connector]')" : ""}) return;
    var moment = button.closest('tr').getAttribute('data-l11-moment');
    var id = button.closest('td').getAttribute('data-l11-connector');
    var key = button.getAttribute('data-l11-cell-key');
    var area = access.get();
    var connector = area.connectors.find(function (item) { return item.id === id; });
    if (connector) openCell(moment, connector, cellsAt(area, moment).find(function (cell) { return cell.key === key; }));
  });
  var save = panel.querySelector('[data-l11-save]');${inline ? String.raw`
  save.refusedCell = function (moment, sent, refused) {
    var area = access.get();
    var connector = area.connectors.find(function (item) { return item.id === sent.connector_id; });
    var cell = cellsAt(area, moment, true).find(function (item) { return item.key === sent.key && item.connector_id === sent.connector_id; });
    return connector && cell && openCell(moment, connector, cell, refused);
  };` : ""}
${inline ? String.raw`  var observedStores = save.storedCount;
  save.cellUnsaved = function () {
    return !!opened && (snapshot(dialog) !== opened.start || Array.from(dialog.querySelectorAll('[data-l11-unit]')).some(function (input) { return input.value !== input.defaultValue; }));
  };
` : ""}  var saveStatus = panel.querySelector('[data-l11-status]');
  var connectorEditor = panel.querySelector('[data-l11-editor]');
  var lastArea = access.get();
  var savedJson = JSON.stringify(lastArea);
  var clean = false;
  function syncSave() {
    // The connector editor owns the button while its PUT is in flight.
    if (save.disabled && !clean) return;
    clean = !connectorEditor.hasAttribute('open') && savedJson === JSON.stringify(access.get());
    if (save.disabled !== clean) save.disabled = clean;
  }
  save.addEventListener('click', function () {
    if (save.disabled && !clean) savedJson = null;
  });
  if (typeof MutationObserver === 'function') {
    var observer = new MutationObserver(function () {
      if (savedJson === null && ${inline ? "observedStores !== save.storedCount" : "saveStatus.textContent === 'Saved'"}) {${inline ? "\n        observedStores = save.storedCount;" : ""}
        savedJson = JSON.stringify(access.get());
        fullRows = new WeakMap();
        renderGrid(access.get());
      }
      syncSave();
    });
    observer.observe(saveStatus, { childList: true });
    observer.observe(save, { attributes: true, attributeFilter: ['disabled'] });
    observer.observe(connectorEditor, { attributes: true, attributeFilter: ['open'] });
  }
  access.changed(function (area) {
    // Removing a connector rebuilds each row. Carry only other connectors' held cells across.
    if (area.connectors.length < lastArea.connectors.length) {
      var ids = new Set(area.connectors.map(function (item) { return item.id; }));
      area.plan.forEach(function (row, index) {
        var old = lastArea.plan[index];
        var full = fullRows.get(old);
        if (full && old.moment === row.moment) {
          var kept = full.filter(function (cell) { return ids.has(cell.connector_id); });
          if (kept.length > row.cells.length) fullRows.set(row, kept);
        }
      });
    }
${inline ? "    if (opened && !area.connectors.some(function (item) { return item.id === opened.connectorId; })) closeEditor();\n" : ""}    lastArea = area;
    renderGrid(area);
    syncSave();
  });
  syncSave();
  renderGrid(access.get());
})();`;
}

export const PLAN_SCRIPT = planScript(false);
export const V2_PLAN_SCRIPT = planScript(true);
