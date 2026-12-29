// The one clean-up after an answer is deleted: the Answers table's Remove, the canvas (✕, Delete key) and "Delete choice".
// Settings kept under the answer's saved value (emoji, unit, message, next screen, what it sets) go with it; left behind they block saving.
// A committed rename replaces the same references in place, before any empty-group cleanup.
export const PRUNE_DELETED_ANSWER = `  function pruneDeletedAnswer(record, choice, rename) {
    var checked = Object.prototype.hasOwnProperty;
    function dyn(node) { return node.props && node.props.dyn || {}; }
    function editGroup(node, group, value) {
      if (value !== undefined) { node.props.dyn[group] = value; return; }
      delete node.props.dyn[group];
      if (!Object.keys(node.props.dyn).length) delete node.props.dyn;
    }
    var key = String(choice.value), options = dyn(record);
    var props = record.props || {}, multi = record.type === 'MultiChoiceCardGroup';
    var remaining = (record.choices || []).concat(props.other && props.other.choices || []);
    function replace(values, match) {
      return rename === undefined ? values.filter(function (v) { return !match(v); }) :
        values.map(function (v) { return match(v) ? rename : v; });
    }
    function matches(value) { return multi ? value === choice.value : String(value) === key; }
    if (!remaining.some(function (row) { return matches(row.value); })) {
      (multi ? ['defaultValue', 'default'] : ['defaultValue']).forEach(function (carrier) {
        var stored = props[carrier];
        if (Array.isArray(stored)) {
          if (!stored.some(matches)) return;
          var kept = replace(stored, matches);
          if (kept.length) props[carrier] = kept; else delete props[carrier];
        } else if (stored != null && matches(stored)) {
          if (rename === undefined) delete props[carrier]; else props[carrier] = rename;
        }
      });
    }
    function same(value) { return value === key; }
    if (remaining.some(function (other) { return String(other.value) === key; })) return;
    var only = options.only_this;
    if (only && only.values.includes(key)) {
      var values = replace(only.values, same);
      editGroup(record, 'only_this', values.length ? Object.assign({}, only, { values: values }) : undefined);
    }
    function rekey(map) {
      var next = Object.create(null);
      Object.keys(map).forEach(function (k) {
        if (k !== key) next[k] = map[k];
        else if (rename !== undefined) next[rename] = map[k];
      });
      return next;
    }
    function updateMap(group, path) {
      var old = options[group]; if (!old || !old[path] || !checked.call(old[path], key)) return;
      var next = Object.assign({}, old); next[path] = rekey(old[path]);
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
      var shown = rename === undefined ? hidden.rows.filter(function (row) { return row.value !== key; }) :
        hidden.rows.map(function (row) { return row.value === key ? Object.assign({}, row, { value: rename }) : row; });
      editGroup(record, 'hidden_answer_media', shown.length ? Object.assign({}, hidden, { rows: shown }) : undefined);
    }
    var sets = options.answer_sets;
    if (sets && checked.call(sets, key)) {
      var left = rekey(sets);
      editGroup(record, 'answer_sets', Object.keys(left).length ? left : undefined);
    }
    updateMap('answer_media', 'items'); updateMap('choice_units', 'labels');
    updateMap('after_answer', 'go_to'); updateMap('after_answer', 'messages');
    var after = dyn(record).after_answer;
    if (after && Array.isArray(after.popup_for) && after.popup_for.includes(key)) {
      var changed = Object.assign({}, after, { popup_for: replace(after.popup_for, same) });
      if (!changed.popup_for.length) delete changed.popup_for;
      editGroup(record, 'after_answer', changed);
    }
  }`;
