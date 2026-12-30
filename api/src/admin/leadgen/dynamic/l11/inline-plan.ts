// Included only by the full editor. Keep the existing readers, templates and plan writers.
export const INLINE_PLAN = String.raw`
  var opened;
  Object.assign(eventDetails, {
    ts_ms: 'Event time (ms)', ts_s: 'Event time (s)', ts_iso: 'Event time (date)',
    referrer: 'Came from', client_ip: 'Visitor IP', test: 'Test event'
  });
  var changeLabels = { unit: "Visitor's unit", after_first_word: 'After first word', unit_label: 'Unit name' };
  fieldTemplate.content.querySelectorAll('select[name=change] option').forEach(function (option) {
    if (changeLabels[option.value]) option.textContent = changeLabels[option.value];
  });
  var card = document.createElement('div');
  card.className = 'event-plan one-card';
  var tools = append(card, 'div');
  tools.className = 'plan-tools';
  var wrapper = grid.parentNode;
  var copyButton = panel.querySelector('[data-l11-open-copy]');
  var copyDialog = panel.querySelector('[data-l11-copy]');
  var show = showChoices[0].parentNode;
  var inline = document.createElement('div');
  inline.setAttribute('data-l11-cell', '');
  inline.setAttribute('role', 'group');
  inline.setAttribute('aria-labelledby', 'l11-cell-title');
  dialog.textContent = '';

  // The Copy plan window: matches by kind, then one table of all events.
  copyDialog.className = 'plan-copy';
  copyDialog.removeAttribute('style');
  copyDialog.querySelector('h3').textContent = 'Copy plan';
  named(copyDialog, 'source_quote').setAttribute('data-entry-list', '');
  var copyTable = copyDialog.querySelector('.table-wrapper');
  copyTable.querySelector('caption').textContent = 'Events';
  copyTable.querySelector('th:last-child').textContent = 'Screens';
  var copyMatches = document.createElement('div');
  copyMatches.className = 'plan-matches';
  copyTable.before(copyMatches);
  var copyFoot = copyDialog.querySelector('.table-actions');
  copyFoot.prepend(copyDialog.querySelector('[data-l11-copy-status]'), copyDialog.querySelector('[data-l11-cancel-copy]'));
  function resetCopy() {
    removedNames.clear();
    copyTable.hidden = true;
    copyMatches.textContent = '';
    ['Connections', 'Screens', 'Questions', 'Parts', 'Variables'].forEach(function (title) {
      var group = append(copyMatches, 'div');
      group.hidden = true;
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', title);
      append(group, 'div', title).className = 'plan-group';
    });
  }
  // The server repeats the reference when the source no longer has the thing it names.
  var removedNames = new Map();
  function copyName(need, popup) {
    var name = need.label;
    if (name === need.ref) name = need.kind === 'screen' || need.kind === 'part' ? 'Removed ' + need.kind :
      name.slice(name.indexOf(':') + 1).replace(/_/g, ' ');
    if (name === 'Removed screen') {
      if (!removedNames.has(need.ref)) removedNames.set(need.ref, removedNames.size + 1);
      name += ' ' + removedNames.get(need.ref);
    }
    return popup ? 'Pop-up \u00b7 ' + name : name;
  }
  function copyMatch(kind, name) {
    var group = copyMatches.children[['connection', 'screen', 'question', 'part', 'variable'].indexOf(kind)];
    group.hidden = false;
    var row = append(group, 'div');
    row.className = 'plan-match';
    append(row, 'span', name).title = name;
    var select = append(row, 'select');
    select.setAttribute('data-entry-list', '');
    return select;
  }
  function copyCells(line, texts) {
    texts.forEach(function (text) { append(line, 'td', text).title = text; });
  }
  grid.mountPlan = function (view) {
    if (card.parentNode) return;
    view.appendChild(card);
    view.classList.add('plan-mounted');
    tools.appendChild(show.querySelector('span'));
    show.className = 'studio-segmented';
    show.setAttribute('data-insp-form', 'joined');
    showChoices[1].textContent = 'Sending only';
    tools.appendChild(show);
    copyButton.textContent = 'Copy plan';
    tools.appendChild(copyButton);
    card.appendChild(gridStatus);
    card.appendChild(answerWarning);
    card.appendChild(wrapper);
    var copyRow = copyDialog.closest('[data-insp-control]');
    card.appendChild(copyRow || copyDialog);
    remove(dialog);
    dialog = inline;
    var reports = append(card, 'details');
    reports.setAttribute('data-plan-names', '');
    append(reports, 'summary', 'Names in reports');
    view.querySelectorAll('[data-insp-control^="scr-event-plan/grid/screen-names"],[data-insp-control^="scr-event-plan/grid/question-names"]').forEach(function (row) {
      reports.appendChild(row);
      var label = row.querySelector('.form-label');
      if (label) label.textContent = row.dataset.inspControl.includes('/screen-') ? 'Screens' : 'Questions';
    });
    card.setAttribute('data-l11-plan', '');
    grid.removeAttribute('aria-describedby');
    grid.className = 'tbl one-table';
    grid.querySelector('caption').hidden = true;
    var legend = panel.querySelector('#l11-grid-legend');
    if (legend) legend.remove();
  };

  function closePlanMenu() {
    var box = grid.querySelector('.builder-menu[open]');
    if (box) box.open = false;
    return box;
  }
  if (document.addEventListener) {
    document.addEventListener('scroll', function () {
      var open = grid.querySelector('.builder-menu[open]');
      if (open) positionPlanMenu(open);
    }, true);
    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      var box = closePlanMenu();
      if (!box) return;
      event.preventDefault();
      box.querySelector('summary').focus();
    });
  }
  if (window.addEventListener) window.addEventListener('resize', closePlanMenu);
  function positionPlanMenu(box) {
    var button = box.querySelector('summary').getBoundingClientRect();
    var pop = box.querySelector('.builder-pop');
    var size = pop.getBoundingClientRect();
    var below = button.bottom + 5;
    pop.style.top = Math.max(4, below + size.height <= window.innerHeight ? below : button.top - 5 - size.height) + 'px';
    pop.style.left = Math.max(4, Math.min(button.right, document.documentElement.clientWidth - 4) - size.width) + 'px';
  }
  function menu(parent, name) {
    var box = append(parent, 'details');
    box.className = 'builder-menu';
    box.name = 'event-plan-options';
    var trigger = append(box, 'summary', '\u22ef');
    trigger.setAttribute('aria-label', name + ' options');
    var pop = append(box, 'div');
    pop.className = 'builder-pop';
    // Measure the open menu during activation, before the browser paints it.
    trigger.addEventListener('click', function (event) {
      if (box.open) return;
      event.preventDefault();
      box.open = true;
      positionPlanMenu(box);
    });
    pop.addEventListener('click', function () { box.open = false; });
    return pop;
  }
  function fold(parent, title, children) {
    var box = append(parent, 'details');
    append(box, 'summary', title);
    children.forEach(function (child) { if (child) box.appendChild(child); });
    return box;
  }
  function rename(input, label) {
    if (!input) return;
    var parent = input.parentNode;
    Array.from(parent.childNodes).forEach(function (node) { if (node.nodeType === 3) node.textContent = label; });
    if (input.hasAttribute('aria-label')) input.setAttribute('aria-label', label);
  }
  function shapeField(row) {
    rename(named(row, 'skip_if_empty'), 'Skip if empty');
    rename(named(row, 'existing_field'), 'Existing accounts');
    var field = named(row, 'field_name');
    if (field.options) field.setAttribute('data-entry-list', '');
    var labels = new Map([
      ['transaction_id', 'Transaction ID'], ['items', 'Items'], ['items[0].item_id', 'Item ID'],
      ['items[0].item_name', 'Item name'], ['items[0].price', 'Item price'], ['items[0].quantity', 'Item quantity'],
      ['user_data.email_address', 'Email'], ['user_data.email', 'Email'], ['user_data.user_id', 'User ID']
    ]);
    if (field.options) Array.from(field.options).forEach(function (o) {
      if (labels.has(o.value)) o.textContent = labels.get(o.value);
      else if (o.value) o.textContent = o.textContent.replace(/_/g, ' ');
    });
    var more = fold(row, 'More', Array.from(row.children).filter(function (node) {
      return node.matches('[data-l11-changes],[data-l11-unit-words],[data-l11-add-change],[data-l11-group],[data-l11-existing-field]') || node.contains(named(row, 'skip_if_empty'));
    }));
    row.querySelector('[data-l11-remove-field]').before(more);
  }
  function switches(select, title) {
    var parent = select.parentNode;
    select.hidden = true;
    rename(select, '');
    if (!parent.querySelector('.form-help')) parent.hidden = true;
    var group = document.createElement('div');
    parent.after(group);
    append(group, 'span', title).className = 'form-label';
    var list = append(group, 'div');
    list.className = 'plan-switches';
    Array.from(select.options).forEach(function (item) {
      var input = append(append(list, 'label', item.textContent), 'input');
      input.type = 'checkbox';
      input.checked = item.selected;
      input.addEventListener('change', function () {
        item.selected = input.checked;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
    });
    if (!list.children.length) append(list, 'span', 'None available');
    return function () { group.remove(); return switches(select, title); };
  }
  function shapeForm(form) {
    ['input', 'change', 'click'].forEach(function (type) {
      form.addEventListener(type, save.cellChanged);
    });
    rename(named(form, 'amplitude_op'), 'Send as');
    rename(named(form, 'browser_only'), 'Browser pixel only');
    rename(named(form, 'only_if_browser_fired'), 'Browser pixel fired');
    var fields = form.querySelector('fieldset');
    var browser = named(form, 'browser_only');
    if (browser) browser.closest('label').className = 'plan-browser';
    var rules = named(form, 'how_often').closest('fieldset');
    rules.querySelector('legend').remove();
    var only = fold(form, 'Only when', [rules]);
    fields.after(only);
    var screensList = named(form, 'screens');
    switches(screensList, 'Screens');
    var parts = named(form, 'parts');
    if (parts) {
      var redraw = switches(parts, 'Parts');
      screensList.addEventListener('change', function () { redraw = redraw(); });
    }
    var popup = form.querySelector('[data-l11-popup-choices]');
    if (popup) {
      popup.parentNode.querySelector('legend').textContent = 'Pop-ups';
      popup.className = 'plan-switches';

      popup.querySelectorAll('button').forEach(function (button) {
        button.hidden = true;
        var input = append(append(popup, 'label', button.textContent), 'input');
        input.type = 'checkbox';
        input.checked = button.getAttribute('aria-pressed') === 'true';
        input.disabled = button.disabled;
        button.switchInput = input;
        input.addEventListener('change', function () { button.click(); });
      });
    }
    form.querySelector('[data-l11-add-field]').textContent = '+ Add field';
    var last = form.querySelector('.table-actions');
    last.appendChild(form.querySelector('[data-l11-apply-cell]'));
    var drop = form.querySelector('[data-l11-remove-cell]');
    if (drop) drop.textContent = 'Remove';
  }
  // Compare controls, including incomplete fields that the plan reader cannot yet validate.
  function snapshot(form) {
    return JSON.stringify(Array.from(form.querySelectorAll('input:not([data-l11-unit]),select,[data-l11-popup]')).map(function (node) {
      return [node.name, node.type === 'checkbox' ? node.checked : node.multiple ? selected(node) : node.value,
        node.getAttribute('data-dyn-spans'), node.getAttribute('aria-pressed')];
    }));
  }
  function placeEditor() {
    if (!opened) return;
    var row = grid.querySelector('[data-l11-moment="' + opened.moment + '"]');
    opened.hideRow = row.hidden;
    opened.hideGroup = row.parentNode.hidden;
    row.hidden = row.parentNode.hidden = false;
    var line = document.createElement('tr');
    row.after(line);
    var cell = append(line, 'td');
    cell.colSpan = row.children.length;
    cell.className = 'one-open';
    cell.appendChild(dialog);
  }
  // Where the rows begin, one pixel up: a row's upper line then lies under the heads' own, never beside it.
  function headEnd() { return grid.tHead.getBoundingClientRect().height - 1; }
  function revealMoment(moment, connectorId) {
    var row = grid.querySelector('[data-l11-moment="' + moment + '"]');
    if (!row || row.hidden) return;
    var bounds = wrapper.getBoundingClientRect();
    var top = bounds.top + headEnd();
    var rect = row.getBoundingClientRect();
    if (rect.top < top || rect.bottom > bounds.bottom) wrapper.scrollTop += rect.top - top;
    var column = row.querySelector('[data-l11-connector="' + connectorId + '"]');
    if (column && column.getBoundingClientRect().right > bounds.right) wrapper.scrollLeft += column.getBoundingClientRect().right - bounds.right;
  }
  function revealEditor() {
    wrapper.scrollLeft = 0;
    var space = wrapper.clientHeight - headEnd() - dialog.offsetHeight;
    var context = Math.max(0, Math.min(space, dialog.closest('tr').previousElementSibling.offsetHeight));
    wrapper.scrollTop += dialog.getBoundingClientRect().top - wrapper.getBoundingClientRect().top - headEnd() - context;
    var first = dialog.querySelector('input[name=event],select[name=action]');
    first.focus({ preventScroll: true });
  }
`;
