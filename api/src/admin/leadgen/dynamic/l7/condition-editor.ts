// This runs in the quote editor's ES5 island. The shared builder stores a flat
// list of fields (OR within a cluster). The pop-up evaluator stores a tree of
// conditions keyed by "when". Values keep their operator-specific JSON types.
export const CONDITION_CONVERSION_SCRIPT = String.raw`
  function conditionValues(source, target) {
    ['value', 'values', 'from', 'to'].forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(source, key)) target[key] = source[key];
    });
    return target;
  }

  function flattenMatch(node, match, result) {
    if (node && Array.isArray(node.conditions)) {
      if (Object.keys(node).some(function (key) { return key !== 'conditions' && key !== 'match'; })) return false;
      if (node.match !== undefined && node.match !== 'all' && node.match !== 'any') return false;
      if (node.conditions.length === 1 || (node.match || 'all') === match) {
        return node.conditions.length > 0 && node.conditions.every(function (child) {
          return flattenMatch(child, match, result);
        });
      }
    }
    result.push(node);
    return true;
  }

  function toBuilderConditions(condition) {
    var groups = [];
    if (condition === undefined) return { groups: groups };
    var match = condition && condition.match === 'any' ? 'any' : 'all';
    var units = [];
    if (!flattenMatch(condition, match, units)) return null;
    var singleFields = Object.create(null);
    var supported = units.every(function (unit, index) {
      var members = [];
      if (!flattenMatch(unit, 'any', members)) return false;
      return members.every(function (leaf) {
        if (!leaf || typeof leaf.when !== 'string' || Object.keys(leaf).some(function (key) {
          return ['when', 'op', 'value', 'values', 'from', 'to'].indexOf(key) < 0;
        })) return false;
        var entry = conditionValues(leaf, { field: leaf.when, op: leaf.op });
        if (members.length > 1) entry.or_group = 'g' + (index + 1);
        else if (match === 'all') {
          // Without an explicit OR cluster the builder ORs repeated fields.
          // Showing two independent bounds on one field that way changes them.
          if (singleFields[entry.field]) return false;
          singleFields[entry.field] = true;
        }
        groups.push(entry);
        return true;
      });
    });
    return supported ? { groups: groups } : null;
  }

  function joinedConditions(match, conditions) {
    return conditions.length === 1 ? conditions[0] : { match: match, conditions: conditions };
  }

  function fromBuilderConditions(builder, match) {
    var groups = builder.groups;
    if (!groups.length) return undefined;
    var leaves = groups.map(function (entry) {
      return conditionValues(entry, { when: entry.field, op: entry.op });
    });
    if (match === 'any') return joinedConditions('any', leaves);
    var byKey = Object.create(null);
    var units = [];
    groups.forEach(function (entry, i) {
      // serializeRows emits or_group only for a cluster of two or more.
      var key = entry.or_group ? 'g:' + entry.or_group : 'f:' + entry.field;
      if (!byKey[key]) {
        byKey[key] = [];
        units.push(byKey[key]);
      }
      byKey[key].push(leaves[i]);
    });
    return joinedConditions('all', units.map(function (unit) { return joinedConditions('any', unit); }));
  }
`;

export const conditionEditorScript = (inline: boolean) => CONDITION_CONVERSION_SCRIPT + String.raw`
  var builder = window.lgRulesBuilder;
  var conditionBox = root.querySelector('#lg-l7-cond');
  var conditionInput = root.querySelector('#lg-l7-cond-input');
  var conditionFields = JSON.parse(root.querySelector('[data-l7-cond-fields]').textContent);
  var cards = conditionBox.querySelector('[data-l7-cond-mount] .lg-rb-cards');
  var activeCondition;

  function conditionSummary(condition) {
    if (condition === undefined) return '';
    var groups = toBuilderConditions(condition);
    var parsed = groups && builder.parseConditions(groups);
    if (!parsed || !parsed.ok) return 'Saved condition uses advanced settings.';
    function labelOf(key) {
      for (var i = 0; i < conditionFields.length; i++) {
        if (conditionFields[i].internal_field === key) return conditionFields[i].label;
      }
      return 'Field no longer on this funnel';
    }
    return builder.cardSentence(parsed.rows, labelOf, builder.makeValueOf(conditionFields),
      condition.match === 'any' ? 'or' : 'and').replace(/^Matches when /, 'When ');
  }

  function pickedFieldsOnly() {
    var custom = cards.querySelectorAll('.lg-rb-field option[value="__lgcustom__"], .lg-rb-field-custom');
    for (var i = 0; i < custom.length; i++) custom[i].parentNode.removeChild(custom[i]);
  }

  function preserveStoredValues(mounted, storedRows, match) {
    var redraw = false;
    storedRows.forEach(function (stored, i) {
      var row = mounted.state.rows[i];
      // A listed answer can spell the same as an explicit Number/Text/Yes-No
      // operand. Restore the original comparison type after the list picked it.
      if (!row || row.field !== stored.field || row.op !== stored.op ||
          row.vtype !== 'choice' || row.value === stored.value) return;
      row.value = stored.value;
      row.vtype = stored.vtype;
      row.vtypeTouched = true;
      redraw = true;
    });
    if (redraw) mounted.setMatch(match);
    // The builder names saved OR clusters on mount. Compare the predicates
    // the visitor evaluates, so a cluster gaining a name stays editable.
    function runtimeJson(serialized) {
      return JSON.stringify(fromBuilderConditions(JSON.parse(serialized), match));
    }
    return runtimeJson(mounted.serialize()) === runtimeJson(builder.serializeRows(storedRows));
  }

  // Two conditions share the one builder box: the trigger's own condition
  // ("trigger") and the rule's "Only when" condition ("show", stored as show_when).
  function storedCondition(rule, slot) {
    return slot === 'show' ? rule.show_when : rule.trigger.condition;
  }

  function setCondition(rule, slot, value) {
    var holder = slot === 'show' ? rule : rule.trigger;
    var key = slot === 'show' ? 'show_when' : 'condition';
    if (value === undefined) delete holder[key];
    else holder[key] = value;
  }

  function setButton(rule, slot) {
    return ruleControl(rule, slot === 'show' ? '[data-l7-show-set]' : '[data-l7-trigger-set]');
  }

  function openCondition(rule, done, slot) {
    slot = slot || 'trigger';
    if (activeCondition && activeCondition.rule === rule && activeCondition.slot === slot) return;
    closeCondition();
    var original = storedCondition(rule, slot);
    var groups = toBuilderConditions(original);
    var active = { rule: rule, slot: slot, original: original, done: done, match: original && original.match === 'any' ? 'any' : 'all' };
    function mount(value, storedRows) {
      conditionInput.value = JSON.stringify(value);
      cards.textContent = '';
      var mounted = builder.mount(cards, conditionInput.value, conditionInput, { fields: conditionFields, match: active.match });
      var preserved = !storedRows || preserveStoredValues(mounted, storedRows, active.match);
      pickedFieldsOnly();
      active.serialized = conditionInput.value;
      return preserved;
    }
    // The builder's read-only Advanced view preserves older/unknown shapes.
    var parsed = groups && builder.parseConditions(groups);
    if (!parsed || !parsed.ok || !mount(groups, parsed.rows)) {
      mount(original);
      button(cards, 'Replace condition').addEventListener('click', function () {
        active.match = 'all';
        mount({ groups: [] });
        setCondition(rule, slot, undefined);
        done();
        cards.querySelector('button').focus();
      });
    }
    activeCondition = active;${inline ? "\n    setButton(rule, slot).parentNode.appendChild(conditionBox);" : ""}
    conditionBox.hidden = false;
    setButton(rule, slot).setAttribute('aria-expanded', 'true');
    (cards.querySelector('.lg-rb-field') || cards.querySelector('button')).focus();
  }

  function closeCondition(rule, cancel, restoreFocus) {
    if (!activeCondition || (rule && rule !== activeCondition.rule)) return;
    if (!cancel) readCondition();
    var active = activeCondition;
    activeCondition = null;
    conditionBox.hidden = true;${inline ? "\n    fields.appendChild(conditionBox);" : ""}
    var set = setButton(active.rule, active.slot);
    set.setAttribute('aria-expanded', 'false');
    if (cancel) {
      setCondition(active.rule, active.slot, active.original);
      active.done();
    }
    if (restoreFocus) set.focus();
  }

  function readCondition() {
    if (!activeCondition) return;
    pickedFieldsOnly();
    if (activeCondition.serialized === conditionInput.value) return;
    activeCondition.serialized = conditionInput.value;
    var next = fromBuilderConditions(JSON.parse(conditionInput.value), activeCondition.match);
    setCondition(activeCondition.rule, activeCondition.slot, next);
    activeCondition.done();
  }
  conditionInput.addEventListener('input', readCondition);
  conditionBox.querySelector('[data-l7-cond-done]').addEventListener('click', function () {
    closeCondition(null, false, true);
  });
  conditionBox.querySelector('[data-l7-cond-cancel]').addEventListener('click', function () {
    closeCondition(null, true, true);
  });
`;

export const CONDITION_EDITOR_SCRIPT = conditionEditorScript(false);
