import { registerInspectorWidget } from "../adapter";
import { CATALOGUE } from "../catalogue.generated";

export const WIDGET_ID = "answers-table";

const rows = "[data-inspector-choices]";
const answers = { roots: [rows, "#lg-choice-add"], populate: "renderChoiceEditor", collect: "collectChoices" };

registerInspectorWidget({
  id: WIDGET_ID,
  lane: "3",
  owns: ["choices", "props.other"],
  source: {
    kind: "legacy-dom",
    selector: rows,
    populate: answers.populate,
    collect: answers.collect,
    uses: {
      answers,
      // Dropdown row inputs already commit via Studio. Fill appends to that same model
      // without asking text inputs to serialize the previously saved answers again.
      range: { roots: answers.roots, populate: "populateRangeAnswers", fill: ["record", "slot"], collect: "", direct: true },
      other: { roots: ["[data-other-editor-block]"], populate: "populateOtherEditor", collect: "collectOther" },
    },
  },
});

const rangeGroup = CATALOGUE.find(entry => entry.id === "part-dropdown")!.controls
  .find(control => control.label === "Fill answers from a number range")!;
const drawn = Object.fromEntries(rangeGroup.items!.map(control => [control.label, control.drawn]));

// The legacy widget calls this populate function inside the Studio island.
export const numberRangeScript = `
function populateRangeAnswers(record, slot) {
  if (typeof renderChoiceEditor === 'function') renderChoiceEditor(record);
  if (slot.resetNumberRange) { slot.resetNumberRange(record.question_id); return; }
  var group = slot.closest('[data-insp-entry]').querySelector('[data-insp-group="${rangeGroup.id}"]');
  var list = slot.querySelector('[data-inspector-choices]');
  if (!group || !list) return;
  var prefix = group.getAttribute('data-insp-group') + '/';
  function field(name) { return group.querySelector('[data-insp-control="' + prefix + name + '"]'); }
  var order = field('order');
  var from = field('from').querySelector('input');
  var to = field('to').querySelector('input');
  var step = field('step').querySelector('input');
  var orderButtons = order.querySelectorAll('[data-insp-option]');
  var fill = document.createElement('button');
  fill.type = 'button';
  fill.className = 'btn btn-sm btn-secondary';
  fill.setAttribute('data-choice-range-fill', '');
  fill.textContent = 'Fill';
  order.appendChild(fill);
  var status = document.createElement('output');
  status.setAttribute('aria-live', 'polite');
  order.appendChild(status);

  var defaults = ${JSON.stringify(drawn)};
  var inspector = window.__LG_INSPECTOR__;
  var descending;
  function selectOrder(label) {
    descending = label === 'High to low';
    Array.prototype.forEach.call(orderButtons, function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-insp-option') === label));
    });
  }
  var previousId = null;
  slot.resetNumberRange = function (id) {
    if (previousId === id) return;
    previousId = id;
    from.value = defaults.From;
    to.value = '';
    to.setAttribute('placeholder', defaults.To);
    step.value = defaults.Step;
    selectOrder(defaults.Order);
    status.textContent = '';
  };
  slot.resetNumberRange(record.question_id);

  function decimalPlaces(number) {
    var parts = String(number).split('e');
    return Math.max(0, (parts[0].split('.')[1] || '').length - Number(parts[1] || 0));
  }
  function fillAnswers() {
    var node = inspector.studio && inspector.studio.selected();
    if (!node || (node.type !== 'DropdownQuestion' && node.type !== 'SearchableDropdownQuestion') ||
        (node.props && node.props.choice_source === 'vehicle')) return;
    var start = Number(from.value);
    var end = to.value === '' ? new Date().getFullYear() - 18 : Number(to.value);
    var increment = Number(step.value);
    if (!from.value.trim() || (to.validity && to.validity.badInput) ||
        !Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(increment) || increment <= 0 || end < start) {
      status.textContent = 'Enter a number for From, an equal or higher To, and a positive Step.';
      return;
    }
    // Step in whole units of the smallest decimal place so 0.1 + 0.2 produces the saved value "0.3".
    var scale = Math.pow(10, Math.max(decimalPlaces(start), decimalPlaces(end), decimalPlaces(increment)));
    var first = Math.round(start * scale);
    var last = Math.round(end * scale);
    var stride = Math.round(increment * scale);
    if (![first, last, stride, last - first].every(Number.isSafeInteger) || stride < 1) {
      status.textContent = 'Use smaller numbers or fewer decimal places.';
      return;
    }
    var count = Math.floor((last - first) / stride) + 1;
    // Each answer is a full Studio editor row. Refuse oversized fills before changing anything.
    if (count > 1000) {
      status.textContent = 'Fill up to 1,000 numbers at a time. Narrow the range or increase Step.';
      return;
    }
    var choices = node.choices || [];
    var present = new Set(choices.map(function (choice) { return String(choice.value); }));
    var lines = [];
    for (var i = 0; i < count; i++) {
      var index = descending ? count - 1 - i : i;
      var value = String((first + index * stride) / scale);
      if (!present.has(value)) lines.push(value + ' = ' + value);
    }
    if (!lines.length) { status.textContent = 'All numbers are already in the list.'; return; }
    // parseBulkChoices supplies the analytics ID for explicit "label = value" pairs (ui-section-studio.ts:16476).
    var added = parseBulkChoices(lines.join('\\n'));
    var newRows = document.createDocumentFragment();
    added.forEach(function (choice) { newRows.appendChild(buildChoiceRow(choice, node)); });
    node.choices = choices.concat(added);
    list.appendChild(newRows);
    populateDefaultControls(node);
    inspector.onInput(slot.getAttribute('data-insp-covers'));
    inspector.studio.afterModelChange();
    status.textContent = lines.length + (lines.length === 1 ? ' answer added.' : ' answers added.');
  }
  // Editing the tool must never collect the answer table. Only its Fill action changes the record.
  function settingChanged(event) { event.stopPropagation(); status.textContent = ''; }
  group.addEventListener('input', settingChanged);
  group.addEventListener('change', settingChanged);
  group.addEventListener('click', function (event) {
    event.stopPropagation();
    var option = event.target.closest('[data-insp-option]');
    if (option) { selectOrder(option.getAttribute('data-insp-option')); status.textContent = ''; }
    if (event.target === fill) fillAnswers();
  });
}`;
