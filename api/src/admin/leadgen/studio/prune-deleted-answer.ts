// The one clean-up after an answer is deleted: the Answers table's Remove, the canvas (✕, Delete key) and "Delete choice".
// Settings kept under the answer's saved value (emoji, unit, message, next screen, what it sets) go with it; left behind they block saving.
export const PRUNE_DELETED_ANSWER = `  function pruneDeletedAnswer(record, choice) {
    var checked = Object.prototype.hasOwnProperty;
    function dyn(node) { return node.props && node.props.dyn || {}; }
    function editGroup(node, group, value) {
      if (value !== undefined) { node.props.dyn[group] = value; return; }
      delete node.props.dyn[group];
      if (!Object.keys(node.props.dyn).length) delete node.props.dyn;
    }
    var key = String(choice.value), options = dyn(record);
    var props = record.props || {}, multi = record.type === 'MultiChoiceCardGroup';
    function matches(value) { return multi ? value === choice.value : String(value) === key; }
    if (!record.choices.some(function (row) { return matches(row.value); })) {
      (multi ? ['defaultValue', 'default'] : ['defaultValue']).forEach(function (carrier) {
        var stored = props[carrier];
        if (Array.isArray(stored)) {
          var kept = stored.filter(function (value) { return !matches(value); });
          if (kept.length === stored.length) return;
          if (kept.length) props[carrier] = kept; else delete props[carrier];
        } else if (stored != null && matches(stored)) {
          delete props[carrier];
        }
      });
    }
    if (options.answer_sets) delete options.answer_sets[key];
    if (record.choices.some(function (other) { return String(other.value) === key; })) return;
    var only = options.only_this;
    if (only && only.values.includes(key)) {
      var values = only.values.filter(function (v) { return v !== key; });
      editGroup(record, 'only_this', values.length ? Object.assign({}, only, { values: values }) : undefined);
    }
    function removeMap(group, path) {
      var old = options[group]; if (!old || !old[path] || !checked.call(old[path], key)) return;
      var next = Object.assign({}, old); next[path] = Object.assign(Object.create(null), old[path]); delete next[path][key];
      if (!Object.keys(next[path]).length && (group !== 'choice_units' || path !== 'labels')) delete next[path];
      if (group === 'answer_media' && !next.items && record.type !== 'ImageCardAnswerGrid' && record.type !== 'IconCardAnswerGrid') next = {};
      if (group === 'after_answer' && !next.messages) {
        if (next.then === 'message_move') next.then = 'move_after';
        else if (next.then === 'message_stay') next = {};
      }
      editGroup(record, group, Object.keys(next).length ? next : undefined);
    }
    var hidden = options.hidden_answer_media;
    if (hidden && Array.isArray(hidden.rows) && hidden.rows.some(function (row) { return row.value === key; })) {
      var shown = hidden.rows.filter(function (row) { return row.value !== key; });
      editGroup(record, 'hidden_answer_media', shown.length ? { rows: shown } : undefined);
    }
    var sets = options.answer_sets;
    if (sets && checked.call(sets, key)) {
      var left = Object.assign(Object.create(null), sets); delete left[key];
      editGroup(record, 'answer_sets', Object.keys(left).length ? left : undefined);
    }
    removeMap('answer_media', 'items'); removeMap('choice_units', 'labels');
    removeMap('after_answer', 'go_to'); removeMap('after_answer', 'messages');
    var after = dyn(record).after_answer;
    if (after && Array.isArray(after.popup_for) && after.popup_for.includes(key)) {
      var changed = Object.assign({}, after, { popup_for: after.popup_for.filter(function (v) { return v !== key; }) });
      if (!changed.popup_for.length) delete changed.popup_for;
      editGroup(record, 'after_answer', changed);
    }
  }`;
