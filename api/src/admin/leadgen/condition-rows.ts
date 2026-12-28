// The rows of the conditions in a window of rules: the pieces of page script that dress what window.lgRulesBuilder drew.
// Each stands inside a script that has modal, qs, qsa and txt of its own.

/** Routing rules and an auction's Offer rules. */
export const TRIM_ROWS = `  /** The visitor facts that are always text need no choice of the kind of value; a sign after a comparison says it twice. */
  function trimRows() {
    Array.prototype.forEach.call(qsa(modal, '.lg-rb-row'), function (line) {
      var kind = qs(line, '.lg-rb-vtype'), field = qs(line, '.lg-rb-field').value;
      txt(qs(line, '.btn-danger'), 'Remove');
      if (kind) { kind.hidden = kind.value === 'text' && /^(utm_|device$|os$|state$)/.test(field); }
      Array.prototype.forEach.call(qsa(line, '.lg-rb-op option'), function (option) { var words = option.textContent.replace(/ \\([^)]*\\)$/, ''); if (words !== option.textContent) { txt(option, words); } });
    });
  }
`;

/** An auction's Offer rules alone; it also takes el, condMount, condOut and mountedConditions. */
export const OFFER_RULE_ROWS = `  // The conditions of this window: one short row each, the answers of a list as switches, every box whole in its title.
  var place = null;
  function lineOf(row) { return qsa(condMount, '.lg-rb-row')[mountedConditions.state.rows.indexOf(row)] || null; }
  function dressConditions() {
    var state = mountedConditions && mountedConditions.state;
    if (!state) { return; }
    if (state.mode === 'raw') {
      var fold = qs(condMount, '.lg-rb-advanced');
      if (fold.classList.contains('lg-frr-fold')) { return; }
      txt(qs(condMount, '.lg-rb-warning'), 'These conditions can\\u2019t be edited here. They stay as stored.');
      fold.classList.add('lg-frr-fold'); condOut.value = '{"groups":[]}'; mountedConditions.serialize = function () { return condOut.value; }; fold.open = false; txt(qs(fold, 'summary'), 'Stored conditions');
      return;
    }
    trimRows();
    qsa(condMount, '.lg-rb-row').forEach(function (line, i) {
      var row = state.rows[i], kind = qs(line, '.lg-rb-vtype'), entry = qs(line, '.lg-rb-chip-entry'), entryKind = qs(line, '.lg-rb-chip-vtype');
      if (kind && kind.value === 'choice' && /^(device|os|state)$/.test(row.field)) { kind.hidden = true; }
      qs(line, '.btn-danger').removeAttribute('aria-label');
      if (entry) {
        // Typed and not added yet: it outlives a redraw of the rows.
        if (!entry.lgKnown) {
          entry.lgKnown = true;
          if (row.draft) { entry.value = row.draft; }
          if (entryKind && row.draftKind) { entryKind.value = row.draftKind; }
          dressList(state, row, line);
        }
        row.draft = entry.value; row.draftKind = entryKind ? entryKind.value : '';
        if (qs(line, '.lg-frr-answers')) { paintAnswers(state, row, line); }
      }
      qsa(line, 'select,input:not([type=checkbox])').forEach(function (box) {
        if (box.getAttribute('aria-invalid') === 'true') { return; }
        var one = box.tagName === 'SELECT' ? box.options[box.selectedIndex] : null, says = one ? one.textContent : /^(text|number)$/.test(box.type) ? box.value : '';
        if (says) { box.title = says; } else { box.removeAttribute('title'); }
      });
    });
    backToPlace(state);
  }
  function dressList(state, row, line) {
    var zone = qs(line, '.lg-rb-val'), chips = qs(zone, '.lg-rb-chips'), pick = qs(zone, '.lg-rb-answer');
    line.insertBefore(qs(line, '.btn-danger'), zone);
    if (!pick) { return; }
    var box = el('div', 'lg-frr-answers');
    box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Answers');
    zone.insertBefore(box, chips);
    chips.hidden = true; pick.hidden = true; pick.nextSibling.hidden = true;
  }
  function answerAt(answers, value) {
    var i;
    for (i = 0; i < answers.length; i++) { if (String(answers[i].stored) === String(value)) { return i; } }
    return -1;
  }
  // One switch per answer, then one per stored value that is none of them. A switch presses the list's own buttons: what is stored stays theirs.
  function paintAnswers(state, row, line) {
    var box = qs(line, '.lg-frr-answers'), chips = qs(line, '.lg-rb-chips'), pick = qs(line, '.lg-rb-answer');
    var answers = state.fields.filter(function (one) { return one.internal_field === row.field; })[0].stored_choices;
    var on = {}, rows = answers.map(function (one, i) { return { key: 'a' + i, says: one.label }; });
    function keyOf(value) { var i = answerAt(answers, value); return i >= 0 ? 'a' + i : typeof value + ':' + value; }
    row.values.forEach(function (one, i) {
      var key = keyOf(one.value);
      if (!on[key] && key.charAt(0) !== 'a') { rows.push({ key: key, says: chips.children[i].firstChild.data }); }
      on[key] = true;
    });
    var all = JSON.stringify(rows), was = qsa(box, 'input'), at = Array.prototype.indexOf.call(was, document.activeElement), top = box.scrollTop;
    if (box.lgAll !== all) {
      box.lgAll = all; txt(box, '');
      rows.forEach(function (one, i) {
        var label = el('label'), it = el('input');
        it.type = 'checkbox'; it.setAttribute('role', 'switch'); it.setAttribute('data-lg-frr-answer', one.key);
        it.addEventListener('change', function () {
          var k;
          if (it.checked) { pick.value = String(i); pick.nextSibling.click(); return; }
          for (k = row.values.length - 1; k >= 0; k--) { if (keyOf(row.values[k].value) === one.key) { qs(chips.children[k], 'button').click(); } }
        });
        label.appendChild(txt(el('span'), one.says)); label.appendChild(it); box.appendChild(label);
      });
      box.scrollTop = was.length && rows.length > was.length ? box.scrollHeight : top;
      if (at >= 0) { qsa(box, 'input')[Math.min(at, rows.length - 1)].focus(); }
    }
    qsa(box, 'input').forEach(function (it) { it.checked = on[it.getAttribute('data-lg-frr-answer')] === true; });
  }
  // A change draws the rows again: the keyboard stays where it was.
  function keepPlace(ev) {
    if (ev.target === condOut) { return; }
    // A box that is left tells its change when the keyboard is already gone from it.
    var at = ev.type === 'change' ? ev.target : document.activeElement, state = mountedConditions && mountedConditions.state;
    place = null;
    if (!state || state.mode === 'raw' || !at || !condMount.contains(at)) { return; }
    var group = at.closest('.lg-rb-cluster'), line = at.closest('.lg-rb-row') || (group && qs(group, '.lg-rb-row'));
    if (!line) { return; }
    var i = Array.prototype.indexOf.call(qsa(condMount, '.lg-rb-row'), line);
    place = { at: at, i: i, row: state.rows[i], or: !at.closest('.lg-rb-row'), name: at.getAttribute('aria-label') };
  }
  function backToPlace(state) {
    if (!place || document.contains(place.at)) { return; }
    var was = place, line = lineOf(was.row), to = null, lines = qsa(condMount, '.lg-rb-row');
    place = null;
    if (!line) { to = lines.length ? qs(lines[Math.min(was.i, lines.length - 1)], '.btn-danger') : state.addBtn; }
    else if (was.or) { to = qs(line.closest('.lg-rb-cluster'), '.lg-rb-clusteractions button'); }
    else if (was.name === 'Field' && was.row.field === '') { to = qs(line, '.lg-rb-field-custom'); }
    else if (was.name === 'Custom field name') { to = qs(line, '.lg-rb-op'); }
    else if (was.name) { to = qs(line, '[aria-label="' + was.name + '"]'); if (to && to.hidden) { to = qs(line, '.lg-rb-value'); } }
    function go() { if (to && !modal.hidden && (!document.activeElement || document.activeElement === document.body)) { to.focus(); } }
    // The name's box is left while its change is told: the browser moves on first.
    if (was.name === 'Custom field name') { setTimeout(go, 0); } else { go(); }
  }
  modal.addEventListener('change', keepPlace, true);
  modal.addEventListener('click', keepPlace, true);
  // A pressed switch tells 'input' before 'change': painted here, it would be back before its own listener reads it.
  modal.addEventListener('input', function (ev) { if (!ev.target.hasAttribute('data-lg-frr-answer')) { dressConditions(); } });
  modal.addEventListener('change', dressConditions);
`;
