import { SPAN_TOKEN_RE } from "../../../public/leadgen/dynamic/shared/variables";
import { COLOUR_NAMES } from "../colour-names";
import { jsonForScriptTag } from "../dynamic/l11/connectors-ui";
import { visualFormatScript } from "../dynamic/l6/inspector-formats";

// Look > Templates (newer editor): the ten page elements and Progress are set in Layout alone. Their groups stay in the
// Settings list and lead to the element there; only Progress has its settings in the inspector, shown beside the canvas.
export const LAYOUT_GROUPS: Readonly<Record<string, string>> = { "theme-frame": "background", "theme-header": "logo", "theme-progress": "progress" };

const STEPS = "theme-progress/style/step-names-named-steps";
const STYLE = "theme-progress/style/";
const COUNTER = "theme-header/header/";
const LOOK = "theme-progress/look/";
const LABEL = LOOK + "show-the-label-e-g-step-2-of-5";
const STEP_NAMES = LOOK + "show-step-names";

/** Before the inspector starts: the order, folds and short names of the progress settings in the funnel editor. */
export const progressPanelMarkupScript = (counterRows: string): string => String.raw`(function () {
  var entry = document.querySelector('[data-insp-templates-host] [data-insp-entry="theme-progress"]');
  var boot = document.getElementById('lg-inspector-bootstrap');
  if (!entry || !boot) return;
  var data = JSON.parse(boot.textContent);
  var steps = data.bindings['${STEPS}'];
  steps.widget = 't127-steps';
  steps.owns = ['sections.segments', 'sections.hide_on', 'counter.hide_on', 'counter.bar_hide_on'];
  // The list of screens without the counter is the widget's above.
  var counter = data.bindings['${COUNTER}screen-counter-today-s-progress-counter-shown-in-the-header'];
  counter.owns = counter.owns.filter(function (path) { return path !== 'counter.hide_on'; });
  // Named steps keep their names until this switch stores that they are hidden: a value of its own, on where none is stored.
  // Switched on it stores true: a value taken away again would leave the drawing as it was.
  data.bindings['${STEP_NAMES}'] = Object.assign({}, data.bindings['${LABEL}'], { path: 'progress.show_step_names', key: 'existing:progress.show_step_names',
    valueMap: [{ option: 'Show', stored: true }, { option: 'Hide', stored: false }] });
  boot.textContent = JSON.stringify(data);
  var second = field('${LABEL}').cloneNode(true);
  second.setAttribute('data-insp-control', '${STEP_NAMES}');
  second.querySelector('[data-insp-input]').setAttribute('data-insp-default-on-path', 'progress.show_step_names');
  field('${LABEL}').querySelector('.form-label').textContent = 'Show the progress count';
  // name() below keeps the row's first words as its tooltip.
  second.querySelector('.form-label').textContent = 'Show the names of the steps';
  Array.prototype.forEach.call(second.querySelectorAll('[aria-label]'), function (el) { el.setAttribute('aria-label', 'Show the names of the steps'); });
  field('${LABEL}').after(second);
  entry.querySelector('[data-insp-tab="Style"]').insertAdjacentHTML('beforeend', ${jsonForScriptTag(counterRows)});
  function field(id) { return entry.querySelector('[data-insp-control="' + id + '"]'); }
  // The track is the Chart colours' own setting; the notes explain older screens.
  ['${LOOK}track-same-colour-as-chart-colours-track', '${STYLE}these-are-today-s-progress-sections-a-label-and-its-screens-',
    '${LOOK}numbered-always-shows-its-numbers', '${LOOK}changes-apply-at-once-there-is-no-separate-save-button-today'].forEach(function (id) {
    var gone = field(id);
    if (gone) gone.remove();
  });
  Array.prototype.forEach.call(field('${STYLE}style').querySelectorAll('[data-insp-option]'), function (button) {
    button.textContent = button.getAttribute('data-insp-option');
  });
  // Two words where the catalogue has seven.
  var fresh = document.querySelector('[data-insp-control="theme-templates/templates/default-for-new-funnels-in-this-quiz"] .form-label');
  if (fresh) { fresh.title = fresh.textContent; fresh.textContent = 'Quiz default'; }
  var scope = document.querySelector('[data-insp-group="theme-templates/templates/apply-dialog"] > summary');
  if (scope) scope.textContent = 'Versions';
  function name(id, words, styles) {
    var row = field(id), label = row && row.querySelector('.form-label');
    if (!row) return;
    if (label) { if (label.textContent !== words) label.title = label.textContent; label.textContent = words; }
    if (styles) row.setAttribute('data-progress-for', styles);
  }
  // Choices too long for a bar are a list. The buttons stay what the inspector reads; the list presses them.
  ['${STYLE}style', '${STYLE}marker-icon-on-track', '${LOOK}position', '${LOOK}position-on-phones'].forEach(function (id) {
    var row = field(id), group = row.querySelector('[role="group"]'), list = document.createElement('select');
    list.className = 'form-select';
    list.setAttribute('data-progress-list', '');
    list.setAttribute('aria-label', row.querySelector('.form-label').textContent.replace(/ [(].*/, ''));
    Array.prototype.forEach.call(group.querySelectorAll('[data-insp-option]'), function (button) {
      list.appendChild(new Option(button.getAttribute('data-insp-option')));
    });
    group.hidden = true;
    group.parentNode.insertBefore(list, group);
  });
  // One box: spot, name, ⋯ and the arrow, as the colours of the other elements (element-panels.ts paints it).
  var names = ${JSON.stringify(COLOUR_NAMES)};
  Array.prototype.forEach.call(entry.querySelectorAll('.lg-insp-colour'), function (box) {
    var select = box.querySelector('select'), spot = box.querySelector('[data-insp-swatch]');
    box.className = 'lg-el-colour';
    select.setAttribute('data-el-colour', '');
    // Theme: Labels is drawn as the page's text, and muted for what is still to come.
    var labels = box.closest('[data-insp-control$="/active-and-completed-steps"]') ? 'text_primary' : box.closest('[data-insp-control$="/upcoming-steps"]') ? 'text_muted' : '';
    if (labels) select.setAttribute('data-el-follows', labels);
    spot.setAttribute('data-el-spot', '');
    spot.removeAttribute('data-insp-swatch');
    Array.prototype.forEach.call(select.options, function (option) { if (names[option.value]) option.textContent = names[option.value]; });
    // The value stays: reading and storing compare it.
    if (labels) select.querySelector('option[data-insp-absent]').textContent = 'Theme: ' + names[labels];
  });
  function fold(words, ids, styles) {
    var rows = ids.map(field).filter(Boolean);
    if (!rows.length) return;
    var box = document.createElement('details'), summary = document.createElement('summary');
    box.className = 'lg-insp-group';
    summary.textContent = words;
    box.appendChild(summary);
    rows[0].parentNode.appendChild(box);
    rows.forEach(function (row) { box.appendChild(row); });
    if (styles) box.setAttribute('data-progress-for', styles);
    return box;
  }
  field('${STEPS}').querySelector('.form-label').remove();
  field('${STEPS}').setAttribute('data-progress-for', 'Named steps|Counter + bar');
  name('${STYLE}marker-icon-on-track', 'Marker', 'Icon on track');
  name('${STYLE}marker-image', 'Marker image', 'Icon on track');
  name('${STYLE}hide-on-screens-that-are-in-no-step', 'Hide outside steps');
  name('${STYLE}count-the-current-screen-as-done', 'Count current screen');
  name('${LABEL}', 'Show label', 'Thin bar|Counter + bar|Dots|Percent|Icon on track');
  name('${STEP_NAMES}', 'Show label', 'Named steps');
  name('${LOOK}active-and-completed-steps', 'Active steps');
  name('${LOOK}upcoming-steps', 'Upcoming steps');
  name('${LOOK}position-on-phones', 'Phone position');
  name('${LOOK}width-on-desktop', 'Desktop width');
  name('${LOOK}stays-on-top-while-scrolling', 'Stay on top');
  name('${LOOK}sticky-row-minimum-height', 'Row height');
  name('${LOOK}space-above-sticky-row', 'Space above');
  name('${LOOK}sticky-row-vertical-padding', 'Row padding');
  fold('Step look', ['${STYLE}step-look', '${STYLE}segment-gap', '${STYLE}segment-corners', '${STYLE}step-labels'], 'Named steps');
  fold('More', ['${STYLE}fills-by', '${STYLE}hide-on-screens-that-are-in-no-step', '${STYLE}count-the-current-screen-as-done'], 'Named steps');
  name('${COUNTER}screen-counter-today-s-progress-counter-shown-in-the-header', 'Counter');
  name('${COUNTER}counter-side', 'Side');
  name('${COUNTER}counter-total', 'Total');
  name('${COUNTER}start-offset', 'Start offset');
  // Shown in the header with every style, Off too.
  fold('Header counter', ['screen-counter-today-s-progress-counter-shown-in-the-header', 'counter-side', 'counter-total', 'start-offset']
    .map(function (key) { return '${COUNTER}' + key; })).setAttribute('data-progress-counter', '');
  fold('Size and place', ['${LOOK}position-on-phones', '${LOOK}thickness', '${LOOK}width', '${LOOK}width-on-desktop']);
  fold('Scrolling', ['${LOOK}stays-on-top-while-scrolling', '${LOOK}sticky-row-minimum-height', '${LOOK}space-above-sticky-row', '${LOOK}sticky-row-vertical-padding']);
}());`;

/** After the inspector: Named steps, the two lists of screens, and the place of the panel beside the canvas. */
export const PROGRESS_PANEL_SCRIPT = String.raw`(function () {
  var inspector = window.__LG_INSPECTOR__;
  var home = document.querySelector('[data-insp-templates-host]');
  var entry = home && home.querySelector('[data-insp-entry="theme-progress"]');
  if (!entry || !inspector || !inspector.widget || inspector.failed) return;
  var quoteId = document.getElementById('lg-quote-editor').getAttribute('data-quote-id');
  var ids = 0;
  ${visualFormatScript}
  function make(tag, words, name) {
    var el = document.createElement(tag);
    if (words) el.textContent = words;
    if (name) el.className = name;
    return el;
  }
  function copy(value) { return JSON.parse(JSON.stringify(value)); }
  function count(n) { return n + (n === 1 ? ' screen' : ' screens'); }
  function screens() { return inspector.progressScreens || []; }
  // What visitors see without steps of their own: one bar called "Progress" over all screens.
  function defaultSteps() { return [{ label: 'Progress', screens: screens().map(function (s) { return s.section_public_id; }) }]; }
  function rows(box, picked, change) {
    var list = make('div', '', 'lg-progress-screens');
    screens().forEach(function (screen) {
      var id = screen.section_public_id, label = make('label'), words = make('span', screen.name), input = make('input');
      words.title = screen.name;
      input.setAttribute('type', 'checkbox');
      input.setAttribute('data-progress-screen', id);
      input.checked = picked.indexOf(id) !== -1;
      input.addEventListener('change', function () { change(id, input.checked); });
      label.appendChild(words);
      label.appendChild(input);
      list.appendChild(label);
    });
    if (!screens().length) list.textContent = 'No screens yet.';
    box.appendChild(list);
  }
  function toggled(list, id, on) {
    var next = list.filter(function (other) { return other !== id; });
    if (on) next.push(id);
    return next;
  }

  function draw(slot, open, focus) {
    var view = slot.progressView;
    slot.textContent = '';
    function changed(what) {
      view[what] = true;
      inspector.onInput('${STEPS}');
    }
    function again(open, focus) { changed('steps'); draw(slot, open, focus); }
    var named = make('div');
    named.setAttribute('data-progress-for', 'Named steps');
    slot.appendChild(named);
    named.appendChild(make('span', 'Steps', 'form-label'));
    view.segments.forEach(function (step, index) {
      var box = make('details', '', 'lg-progress-step'), line = make('summary'), title = make('b'), many = make('small');
      line.appendChild(title);
      line.appendChild(many);
      box.appendChild(line);
      box.open = open === index;
      var caption = make('label', 'Name', 'form-label'), input = make('input', '', 'form-input'), wrong = make('p', '', 'lg-progress-wrong');
      input.id = 'lg-progress-step-' + (++ids);
      caption.htmlFor = input.id;
      input.setAttribute('type', 'text');
      input.maxLength = 40;
      input.value = step.label;
      input.setAttribute('data-dyn-spans', JSON.stringify(step.spans || {}));
      wrong.setAttribute('role', 'alert');
      function told() {
        title.textContent = step.label.replace(${SPAN_TOKEN_RE}, '{…}') || 'Step ' + (index + 1);
        title.title = title.textContent;
        many.textContent = count(step.screens.length);
        wrong.textContent = step.label.trim() || !view.asked ? '' : 'Name this step.';
        wrong.hidden = !wrong.textContent;
        input.setAttribute('aria-invalid', String(!wrong.hidden));
      }
      told();
      step.told = told;
      var variable = make('button', '+ Variable', 'btn btn-secondary btn-sm'), formats = make('div'), before;
      variable.type = 'button';
      variable.setAttribute('data-dyn-var-target', input.id);
      variable.setAttribute('data-quote-id', quoteId);
      variable.setAttribute('aria-haspopup', 'dialog');
      variable.addEventListener('click', function () { before = { text: input.value, spans: input.getAttribute('data-dyn-spans') }; });
      formats.id = input.id + '-formats';
      input.addEventListener('input', function () {
        var long = before && input.value.length > 40;
        if (long) {
          input.value = before.text;
          input.setAttribute('data-dyn-spans', before.spans);
        }
        before = null;
        step.label = input.value;
        var all = JSON.parse(input.getAttribute('data-dyn-spans') || '{}'), used = {};
        input.value.replace(${SPAN_TOKEN_RE}, function (token, key) {
          if (Object.prototype.hasOwnProperty.call(all, key)) used[key] = all[key];
          return token;
        });
        if (Object.keys(used).length) step.spans = used; else delete step.spans;
        view.asked = true;
        told();
        if (long) { wrong.textContent = 'Shorten the name first.'; wrong.hidden = false; }
        changed('steps');
      });
      [caption, input, wrong, variable, formats, make('span', 'Screens', 'form-label')].forEach(function (el) { box.appendChild(el); });
      rows(box, step.screens, function (id, on) {
        // A screen stands in one step only.
        view.segments.forEach(function (other) {
          if (other === step || on && other.screens.indexOf(id) !== -1) other.screens = toggled(other.screens, id, on && other === step);
          other.told();
        });
        Array.prototype.forEach.call(named.querySelectorAll('[data-progress-screen="' + id + '"]'), function (input) { input.checked = on && box.contains(input); });
        changed('steps');
      });
      var acts = make('div', '', 'lg-progress-acts');
      function act(words, label, run, off) {
        var button = make('button', words, 'btn btn-secondary btn-sm');
        button.type = 'button';
        button.disabled = !!off;
        button.setAttribute('aria-label', label + ' step ' + (index + 1));
        button.addEventListener('click', run);
        acts.appendChild(button);
        return button;
      }
      function move(by) {
        view.segments.splice(index + by, 0, view.segments.splice(index, 1)[0]);
        again(index + by, true);
      }
      if (view.segments.length > 1) {
        act('↑', 'Move up', function () { move(-1); }, index === 0);
        act('↓', 'Move down', function () { move(1); }, index === view.segments.length - 1);
        act('Remove', 'Remove', function () { view.segments.splice(index, 1); again(-1); }).setAttribute('data-progress-remove', '');
      }
      if (acts.children.length) box.appendChild(acts);
      box.addEventListener('toggle', function () {
        if (box.open) Array.prototype.forEach.call(named.querySelectorAll('.lg-progress-step[open]'), function (other) { if (other !== box) other.open = false; });
      });
      named.appendChild(box);
      l6Formats.bind(input, quoteId);
      if (focus && open === index) input.focus();
    });
    var under = make('div', '', 'lg-progress-acts');
    if (view.segments.length < 8) {
      var add = make('button', '+ Add step', 'lg-progress-add');
      add.type = 'button';
      add.addEventListener('click', function () {
        view.segments.push({ label: '', screens: [] });
        again(view.segments.length - 1, true);
      });
      under.appendChild(add);
    }
    if (view.own) {
      var reset = make('button', 'Reset steps', 'lg-progress-add');
      reset.type = 'button';
      reset.addEventListener('click', function () {
        view.segments = defaultSteps();
        view.reset = true;
        view.asked = false;
        again(-1);
      });
      under.appendChild(reset);
    }
    named.appendChild(under);

    function hiding(words, key, styles) {
      var box = make('details', '', 'lg-insp-group'), line = make('summary');
      box.setAttribute('data-progress-for', styles);
      box.setAttribute('data-progress-hide', key);
      function told() { line.textContent = words + (view[key].length ? ' (' + view[key].length + ')' : ''); }
      told();
      box.appendChild(line);
      box.open = view.open[key] === undefined ? view[key].length > 0 || style() === 'Counter + bar' : view.open[key];
      line.addEventListener('click', function () { view.open[key] = !box.open; });
      rows(box, view[key], function (id, on) {
        view[key] = toggled(view[key], id, on);
        told();
        changed(key + 'Changed');
      });
      slot.appendChild(box);
    }
    hiding('Hide counter on', 'counter', 'Counter + bar');
    hiding('Hide bar on', 'bar', 'Named steps|Counter + bar');
    paint();
  }

  inspector.widget('t127-steps', {
    populate: function (record, slot) {
      var sections = record.sections, counter = record.counter || {}, last = slot.progressView;
      var own = !!(sections && sections.segments && sections.segments.length);
      var bar = own && sections.hide_on || counter.bar_hide_on || counter.hide_on || [];
      var shown = JSON.stringify([own ? sections.segments : defaultSteps(), counter.hide_on || [], bar]);
      // The answer to one's own Save, or the draft read again: the boxes stay as they are, the caret too.
      if (last && last.shown === shown) return;
      if (last && JSON.stringify([bare(last), last.counter, last.bar]) === shown) {
        last.shown = shown; last.own = own; last.steps = last.reset = last.counterChanged = last.barChanged = false;
        last.barOwn = !!counter.bar_hide_on;
        return;
      }
      slot.progressView = { shown: shown, own: own, segments: own ? copy(sections.segments) : defaultSteps(), open: last ? last.open : {},
        counter: (counter.hide_on || []).slice(), bar: bar.slice(), barOwn: !!counter.bar_hide_on };
      draw(slot, -1);
    },
    collect: function (record, slot) {
      var view = slot.progressView;
      if (!view) return;
      if (view.steps) {
        var nameless = view.segments.findIndex(function (step) { return !step.label.trim(); });
        if (nameless !== -1) {
          var error = new Error('Step ' + (nameless + 1) + ' has no name.');
          error.name = 'InspectorSaveError';
          throw error;
        }
        if (!record.sections) record.sections = {};
        // Back to no steps: the whole group goes with them, the bar keeps its own list (progressWriteBody).
        record.sections.segments = view.reset && JSON.stringify(bare(view)) === JSON.stringify(defaultSteps()) ? [] : bare(view);
      }
      var steps = record.sections && record.sections.segments;
      if (view.steps || view.barChanged) {
        if (steps) record.sections.hide_on = view.bar.slice();
      }
      if (view.barChanged && !(steps && steps.length) || view.counterChanged && !steps && !view.barOwn) {
        if (!record.counter) record.counter = { hide_on: view.counter.slice() };
        record.counter.bar_hide_on = view.bar.slice();
      }
      if (view.counterChanged) {
        if (!record.counter) record.counter = {};
        record.counter.hide_on = view.counter.slice();
      }
    }
  });
  function bare(view) { return copy(view.segments); } // the functions on them don't travel

  // Which settings the picked style has. Off: only the Style.
  function style() {
    var on = entry.querySelector('[data-insp-control="${STYLE}style"] [data-insp-option][aria-pressed="true"]');
    return on ? on.getAttribute('data-insp-option') : '';
  }
  function paint() {
    var now = style();
    var look = entry.querySelector('[data-insp-tab="Look"]');
    if (look) {
      var steps = entry.querySelector('[data-insp-control="${STEPS}"] [data-insp-widget-slot]');
      var view = steps && steps.progressView;
      function notice(key, words, visible) {
        var line = look.querySelector('[' + key + ']');
        if (!line) {
          line = document.createElement('p');
          line.setAttribute(key, '');
          line.setAttribute('role', 'note');
          line.textContent = words;
          look.prepend(line);
        }
        if (line.hidden === visible) line.hidden = !visible;
      }
      notice('data-l6-no-steps', 'No named steps · Default bar “Progress”', now === 'Named steps' && !(view && (view.own || view.steps)));
      notice('data-numbered-label', 'Numbered steps need labels.', now.indexOf('Numbered') === 0);
    }
    Array.prototype.forEach.call(entry.querySelectorAll('[data-progress-list]'), function (list) {
      var group = list.nextElementSibling, on = group.querySelector('[data-insp-option="Follow the template"][aria-pressed="true"]') || group.querySelector('[data-insp-option][aria-pressed="true"]'), kept = list.querySelector('[data-kept]');
      // A stored value the list doesn't have is shown, and never changed by itself.
      if (!on && !kept) { kept = new Option('Own value'); kept.setAttribute('data-kept', ''); kept.disabled = true; list.appendChild(kept); }
      if (on && kept) kept.remove();
      var words = on ? on.getAttribute('data-insp-option') : 'Own value';
      if (list.value !== words) list.value = words;
      list.disabled = !!group.querySelector('[data-insp-option]:disabled');
    });
    Array.prototype.forEach.call(entry.querySelectorAll('.lg-el-colour [data-insp-own]>summary'), function (more) { if (more.textContent !== '\u22ef') more.textContent = '\u22ef'; });
    entry.toggleAttribute('data-progress-none', now === 'Off');
    Array.prototype.forEach.call(entry.querySelectorAll('[data-progress-for]'), function (row) {
      row.toggleAttribute('data-progress-off', row.getAttribute('data-progress-for').split('|').indexOf(now) === -1);
    });
    var tab = now === 'Off' && entry.querySelector('[data-insp-tab-btn="Style"][aria-selected="false"]');
    if (tab) tab.click();
  }
  // A closed group that holds something stored opens once for each funnel; after that it stays as the person left it.
  var opened;
  function openStored() {
    var root = document.getElementById('lg-quote-editor'), funnel = root.getAttribute('data-variant-funnel-id');
    if (opened === funnel || !entry.querySelector('[data-insp-control="${STYLE}style"] [aria-pressed="true"]')) return;
    opened = funnel;
    Array.prototype.forEach.call(entry.querySelectorAll('.lg-insp-group:not([data-progress-hide])'), function (box) {
      if (Array.prototype.some.call(box.querySelectorAll('input[type=number]'), function (input) { return input.value !== ''; }) ||
        Array.prototype.some.call(box.querySelectorAll('input[type=checkbox]'), function (input) { return input.checked && !input.disabled; }) ||
        box.hasAttribute('data-progress-counter') && box.querySelector('[aria-pressed="true"]:not([data-insp-option="Off"]):not(:disabled)')) box.open = true;
    });
  }
  // After Reset a setting of the steps keeps the group: the default step is sent with it.
  ['click', 'change'].forEach(function (name) {
    entry.addEventListener(name, function (event) {
      var row = event.target.closest('[data-insp-control^="${STYLE}"]'), id = row ? row.getAttribute('data-insp-control') : '';
      if (!row || id === '${STEPS}' || /[/](style|marker[^/]*)$/.test(id) || name === 'click' && !event.target.closest('[data-insp-option]')) return;
      var slot = entry.querySelector('[data-insp-control="${STEPS}"] [data-insp-widget-slot]');
      if (slot && slot.progressView) slot.progressView.reset = false;
    }, true);
  });
  // A list says input before change: the editor would paint the old choice back in between.
  entry.addEventListener('input', function (event) { if (event.target.hasAttribute('data-progress-list')) event.stopPropagation(); });
  entry.addEventListener('change', function (event) {
    if (!event.target.hasAttribute('data-progress-list')) return;
    event.stopPropagation(); // the pressed button is the change
    // One press: it paints the list again at once, so the picked words are read before it.
    var words = event.target.value, button = Array.prototype.filter.call(event.target.nextElementSibling.querySelectorAll('[data-insp-option]'), function (button) {
      return button.getAttribute('data-insp-option') === words;
    })[0];
    if (button) button.click();
    paint();
  });
  if (typeof MutationObserver === 'function') Array.prototype.forEach.call(entry.querySelectorAll('[data-progress-list]'), function (list) {
    new MutationObserver(paint).observe(list.nextElementSibling, { subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'disabled'] });
  });
  inspector.on('populate', function () { paint(); openStored(); });
  inspector.on('changes', paint);
  // Save asks for a name that is missing, at its box.
  document.addEventListener('click', function (event) {
    if (!event.target.closest || !event.target.closest('#lg-variant-save,[data-insp-host-save]')) return;
    var slot = entry.querySelector('[data-insp-control="${STEPS}"] [data-insp-widget-slot]'), view = slot && slot.progressView;
    if (!view || !view.steps) return;
    view.asked = true;
    view.segments.forEach(function (step, index) {
      step.told();
      if (!step.label.trim()) slot.querySelectorAll('.lg-progress-step')[index].open = true;
    });
  }, true);

  // The one panel stands beside the canvas while Progress is picked there, else in Settings.
  var root = entry.closest('[data-insp-root]'), place = home.querySelector('[data-progress-place]'), after = root.nextSibling;
  var host = root.parentNode, picked = 'progress', leads = ${JSON.stringify(LAYOUT_GROUPS)};
  function press(selector) { var button = home.querySelector(selector); if (button) button.click(); }
  inspector.progressSeat = function (leaving) {
    var layout = !leaving && home.classList.contains('active') && home.getAttribute('data-template-mode') !== 'settings';
    if (layout && picked === 'progress') {
      if (inspector.screens.current() !== 'theme-progress') inspector.screens.open('theme-progress');
      if (root.parentNode !== place) place.appendChild(root);
      return;
    }
    if (root.parentNode === place) host.insertBefore(root, after);
    if (!layout && !leaving && home.classList.contains('active') && leads[inspector.screens.current()]) {
      try { inspector.screens.open('theme-colours'); } catch (error) {
        // A step without its name keeps its panel.
        if (!error || error.name !== 'InspectorSaveError') throw error;
        picked = 'progress';
        press('[data-tplbox-pick="progress"]');
        press('[data-template-view="layout"]');
      }
    }
  };
  function lead(id) {
    press('[data-template-view="layout"]');
    press('[data-tplbox-pick="' + leads[id] + '"]');
  }
  inspector.progressLead = function (id) {
    if (!leads[id]) return false;
    lead(id);
    return true;
  };
  home.addEventListener('click', function (event) {
    var pick = event.target.closest('[data-tplbox-pick]');
    if (pick) { picked = pick.getAttribute('data-tplbox-pick'); inspector.progressSeat(); }
  });
}());`;
