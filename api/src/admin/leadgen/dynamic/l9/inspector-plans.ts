import { renderVarPickerButton } from "../var-picker";

// "Hide the line while" choices, in the stored order (model NOTE_HIDE_CHOICES).
const noteHide = [["exit", "An exit price list applies"], ["code", "A discount code applies"]] as const;

const itemCopy = [
  ["heading", "Heading above the card"],
  ["name", "Name shown"],
  ["note", "Line under the name"],
  ["summary_name", "Name in the summary"],
  ["badge", "Badge"],
  ["ribbon", "Ribbon text"],
] as const;

// The island reuses one inspector across selections. The templates supply
// labelled controls as the selected Checkout's products and versions arrive.
export function plansSettingsHtml(): string {
  return `<div data-l9-plans-settings></div>
    <template data-l9-plans-form>
      <div data-l9-products></div>
      <div class="form-group"><label class="form-label" for="l9-picked-first">Picked first</label>
        <select class="form-input" id="l9-picked-first"></select></div>
      <div data-l9-variants></div><p class="form-help" role="status" data-l9-versions-status hidden></p>
      <div class="form-group"><label class="form-label" for="l9-most-popular">Most popular</label>
        <select class="form-input" id="l9-most-popular"></select>
        <p class="form-help">A plan's own Ribbon text below replaces this ribbon on that plan.</p></div>
      <fieldset class="form-group lg-inspector-field" data-l9-timed>
        <legend class="form-label">Discount while a timer runs</legend>
        <p class="form-help">The price list applies until the timer ends. Then the plans, the summary and the payment show the full price.</p>
        <div class="form-group"><label class="form-label" for="l9-timed-list">Price list</label>
          <select class="form-input" id="l9-timed-list"></select></div>
        <div class="form-group"><label class="form-label" for="l9-timed-timer">Timer</label>
          <select class="form-input" id="l9-timed-timer" aria-describedby="l9-timed-status"></select></div>
        <p class="form-help" id="l9-timed-status" role="status"><span data-l9-timed-warning></span> <span data-l9-timed-help></span></p>
      </fieldset>
      <div data-l9-items></div>
    </template>
    <template data-l9-product-row><div class="studio-row-between">
      <label class="lg-check-label">Show <span></span></label><span class="lg-check"><input type="checkbox"></span>
    </div></template>
    <template data-l9-note-version><div class="studio-row-between">
      <label class="lg-check-label">In version <span></span></label><span class="lg-check"><input type="checkbox"></span>
    </div></template>
    <template data-l9-version-row><div class="form-group" data-l9-variant>
      <label class="form-label">Picked first for <span></span></label><span data-l9-retired hidden> (no longer used)</span>
      <select class="form-input"></select>
    </div></template>
    <template data-l9-item-row><fieldset class="form-group lg-inspector-field" data-l9-item>
      <legend class="form-label"></legend>
      ${itemCopy.map(([key, label]) => `<div class="form-group" data-l9-copy="${key}"${key === "summary_name" ? ' data-l9-mode-only="buy"' : ""}>
        <div class="studio-row-between"><label class="form-label">${label}</label>${renderVarPickerButton("l9-item-" + key)}</div>
        <textarea rows="1" class="form-input" maxlength="${key === "badge" ? 24 : 200}"></textarea></div>`).join("")}
      <fieldset class="form-group" data-l9-note-when>
        <legend class="form-label">Show the line under the name</legend>
        <p class="form-help">Always, unless you choose below. Then it shows when any choice is true.</p>
        <div data-l9-note-versions></div>
        <div class="form-group"><label class="form-label">After the visitor picks a plan other than</label>
          <select class="form-input" data-l9-note-other></select></div>
      </fieldset>
      <fieldset class="form-group" data-l9-note-hide>
        <legend class="form-label">Hide the line while</legend>
        ${noteHide.map(([key, label]) => `<div class="studio-row-between">
          <label class="lg-check-label">${label}</label><span class="lg-check"><input type="checkbox" data-l9-note-hide-choice="${key}"></span>
        </div>`).join("")}
      </fieldset>
      <input type="hidden" data-l9-media>
      <img class="lg-choice-thumb" alt="" hidden>
      <button type="button" class="btn btn-secondary btn-sm" data-l9-choose>Choose picture</button>
      <button type="button" class="btn btn-secondary btn-sm" data-l9-remove hidden>Remove picture</button>
    </fieldset></template>`;
}

// Composed inside the Checkout group's closure, with its source cache, span
// handling and the Studio island's media picker.
export const PLANS_SETTINGS_SCRIPT = `
  var itemTextFields = ${JSON.stringify([...itemCopy.map(([key]) => key), "media_alt"])};
  var planView;
  var sectionVersions;

  function sourceProducts(value, mode) {
    function choice(id) {
      return (sourceOptions || []).find(function (option) { return option.value === id; });
    }
    var source = choice(value);
    if (!source) return null;
    var offers = value.indexOf('auction:') === 0
      ? (source.row.offers || []).map(function (id) { return choice('offer:' + id); })
      : [source];
    var seen = Object.create(null);
    var products = [];
    offers.forEach(function (offer) {
      (offer && offer.row.products || []).forEach(function (product) {
        if (seen[product.key]) return;
        seen[product.key] = true;
        if (product.addon === (mode === 'one_tap')) products.push(product);
      });
    });
    return products;
  }

  // Extra price lists of the picked offer, or of every offer in the picked auction.
  function sourceLists(value) {
    function choice(id) {
      return (sourceOptions || []).find(function (option) { return option.value === id; });
    }
    var source = choice(value);
    if (!source) return null;
    var offers = value.indexOf('auction:') === 0
      ? (source.row.offers || []).map(function (id) { return choice('offer:' + id); })
      : [source];
    var seen = Object.create(null);
    var lists = [];
    offers.forEach(function (offer) {
      (offer && offer.row.price_lists || []).forEach(function (list) {
        if (!list || list.kind !== 'extra' || seen[list.key]) return;
        seen[list.key] = true;
        lists.push({ value: list.key, label: list.name });
      });
    });
    return lists;
  }

  var timerLoads = Object.create(null);
  function timerQuote() {
    var frame = document.querySelector('[data-frame-pick-quote]');
    return (frame && frame.value) || new URLSearchParams(window.location.search).get('quote_id') || '';
  }
  function loadTimers(quote) {
    if (timerLoads[quote]) return timerLoads[quote];
    var request = timerLoads[quote] = fetch('/api/admin/leadgen/dyn/variables?quote_id=' + encodeURIComponent(quote), {
      credentials: 'same-origin', headers: { Accept: 'application/json' }
    }).then(function (response) {
      if (!response.ok) throw new Error('Could not load timers.');
      return response.json();
    }).then(function (data) {
      var timers = [];
      ((data && data.groups) || []).forEach(function (group) {
        (group.items || []).forEach(function (item) {
          if (item && typeof item.id === 'string' && item.id.indexOf('timer:') === 0) timers.push({ value: item.id.slice(6), label: item.label });
        });
      });
      // Reopening the part after the first timer is created must read it from the quote.
      if (!timers.length) delete timerLoads[quote];
      return timers;
    });
    request.catch(function () { if (timerLoads[quote] === request) delete timerLoads[quote]; });
    return request;
  }

  function timedChoices(select, choices, value) {
    select.textContent = '';
    appendOption(select, '', 'Not used');
    var listed = false;
    (choices || []).forEach(function (choice) {
      appendOption(select, choice.value, choice.label);
      if (choice.value === value) listed = true;
    });
    if (value && !listed) appendOption(select, value, 'Custom (kept)');
    select.value = value;
  }

  function timedStatus(view, help) {
    var waiting = view.timedList.value && !view.timedTimer.value;
    view.timedTimer.firstChild.textContent = waiting ? 'Waiting for a timer' : 'Not used';
    view.form.querySelector('[data-l9-timed-warning]').textContent = waiting ? 'Pick a timer' : '';
    view.form.querySelector('[data-l9-timed-help]').textContent = help || '';
  }

  function renderTimed(view) {
    var timed = (view.node.props || {}).timed_list || {};
    var lists = sourceLists(view.source);
    timedChoices(view.timedList, lists, timed.list || '');
    timedChoices(view.timedTimer, null, timed.timer || '');
    if (view.timedList.value) showTimers(view);
    else timedStatus(view, lists && !lists.length ? 'This offer has no extra price lists yet.' : '');
  }

  // The quote's timers are read once a price list is picked.
  function showTimers(view) {
    if (!view.timedList.value) {
      timedChoices(view.timedTimer, null, '');
      timedStatus(view);
      return;
    }
    var quote = timerQuote();
    if (!quote) {
      timedStatus(view, 'Pick the quote in the preview bar to list its timers.');
      return;
    }
    timedStatus(view, 'Loading timers\\u2026');
    loadTimers(quote).then(function (timers) {
      if (planView !== view || !view.timedList.value || timerQuote() !== quote) return;
      timedChoices(view.timedTimer, timers, view.timedTimer.value);
      timedStatus(view, timers.length ? '' : 'Add a timer in Funnel tools \\u203a Values.');
    }, function () {
      if (planView !== view || !view.timedList.value || timerQuote() !== quote) return;
      timedStatus(view, 'Could not load timers. Pick the price list again to retry.');
    });
  }

  function collectTimed(view, props) {
    var list = view.timedList.value;
    var timer = view.timedTimer.value;
    if (!list) delete props.timed_list;
    else if (!props.timed_list || props.timed_list.list !== list || props.timed_list.timer !== (timer || undefined)) {
      props.timed_list = timer ? { list: list, timer: timer } : { list: list };
    }
  }

  function loadPlanVersions() {
    var id = typeof state !== 'undefined' && state.public_id;
    if (sectionVersions && sectionVersions.id === id) return;
    var versions = sectionVersions = { id: id, labels: [], complete: !id, failed: false };
    if (!id) return;
    function read(url) {
      return fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } }).then(function (res) {
        if (!res.ok) throw new Error('Could not load versions.');
        return res.json();
      });
    }
    function add(label) {
      if (typeof label === 'string' && label && versions.labels.indexOf(label) === -1) versions.labels.push(label);
    }
    read('/api/admin/leadgen/sections/' + encodeURIComponent(id) + '/usage').then(function (data) {
      var quotes = [];
      data.usage.variants.forEach(function (row) {
        if (row.variant_label != null) add(row.variant_label);
        else if (row.quote_public_id && quotes.indexOf(row.quote_public_id) === -1) quotes.push(row.quote_public_id);
      });
      return Promise.all(quotes.map(function (quote) {
        return read('/api/admin/leadgen/quotes/' + encodeURIComponent(quote) + '/variants').then(function (result) {
          return result.items.map(function (row) { return row.variant_label; });
        }).catch(function () { versions.failed = true; return []; });
      }));
    }).then(function (groups) {
      groups.forEach(function (labels) { labels.forEach(add); });
      versions.complete = !versions.failed;
    }).catch(function () { versions.failed = true; }).then(function () {
      if (versions === sectionVersions && planView) renderVersions(planView);
    });
  }

  function clonePlanRow(view, template) {
    return view.root.querySelector(template).content.cloneNode(true).children[0];
  }

  function labelControl(row, input, id) {
    row.querySelector('label').setAttribute('for', id);
    input.setAttribute('id', id);
  }

  function planOptions(select, shown, empty, value) {
    select.textContent = '';
    if (empty) appendOption(select, '', empty);
    shown.forEach(function (product) { appendOption(select, product.key, product.name); });
    select.value = value;
    select.l9Initial = select.value;
    select.l9Edited = false;
  }

  function planChoiceEdited(select) {
    var edited = select.l9Edited || select.l9Initial !== select.value;
    select.l9Initial = select.value;
    select.l9Edited = false;
    return edited;
  }

  function shownProducts(view) {
    return view.rows.filter(function (row) { return row.check.checked; }).map(function (row) { return row.product; });
  }

  // The visitor sees the line under the name when any ticked version matches or
  // after tapping a plan other than the chosen one. Nothing chosen: always.
  function noteVersions(row) {
    if (!row.noteBoxes) return (row.noteWhen && row.noteWhen.versions || []).slice();
    return row.noteBoxes.filter(function (box) { return box.input.checked; }).map(function (box) { return box.label; });
  }

  function renderNoteVersions(view, row) {
    var ticked = noteVersions(row);
    var labels = sectionVersions.labels.slice();
    ticked.forEach(function (label) { if (labels.indexOf(label) === -1) labels.push(label); });
    var list = row.item.querySelector('[data-l9-note-versions]');
    list.textContent = '';
    row.noteBoxes = labels.map(function (label, index) {
      var choice = clonePlanRow(view, '[data-l9-note-version]');
      var input = choice.querySelector('input');
      labelControl(choice, input, 'l9-note-' + row.product.key + '-version-' + index);
      choice.querySelector('label span').textContent = label;
      input.checked = ticked.indexOf(label) !== -1;
      list.appendChild(choice);
      return { label: label, input: input };
    });
  }

  function readNoteWhen(row) {
    var when = {};
    var versions = noteVersions(row);
    if (versions.length) when.versions = versions;
    if (row.noteOther.value) when.other_than = row.noteOther.value;
    else if (row.noteWhen && row.noteWhen.other_than && !row.noteOther.querySelector('option')) when.other_than = row.noteWhen.other_than;
    return Object.keys(when).length ? when : undefined;
  }

  function renderVersions(view) {
    var saved = (view.node.props || {}).picked_first_by_variant || [];
    var labels = sectionVersions.labels.slice();
    saved.forEach(function (entry) { if (labels.indexOf(entry.label) === -1) labels.push(entry.label); });
    var shown = shownProducts(view);
    var list = view.form.querySelector('[data-l9-variants]');
    list.textContent = '';
    view.variants = labels.map(function (label, index) {
      var row = clonePlanRow(view, '[data-l9-version-row]');
      row.setAttribute('data-l9-variant', label);
      row.querySelector('label span').textContent = label;
      row.querySelector('[data-l9-retired]').hidden = !sectionVersions.complete || sectionVersions.labels.indexOf(label) !== -1;
      var select = row.querySelector('select');
      labelControl(row, select, 'l9-variant-' + index);
      var entry = saved.find(function (override) { return override.label === label; });
      planOptions(select, shown, 'Same as above', entry ? entry.product : '');
      select.disabled = !shown.length && !entry;
      list.appendChild(row);
      return { label: label, select: select };
    });
    view.rows.forEach(function (row) { renderNoteVersions(view, row); });
    var status = view.form.querySelector('[data-l9-versions-status]');
    status.hidden = sectionVersions.complete;
    status.textContent = sectionVersions.failed ? 'Could not load all versions. Reopen the section to retry.' :
      sectionVersions.complete ? '' : 'Loading versions\\u2026';
  }

  function renderPlanChoices(view) {
    var props = view.node.props || {};
    var shown = shownProducts(view);
    var first = shown.find(function (product) { return product.key === props.picked_first; }) || shown[0];
    var popular = shown.find(function (product) { return product.key === props.most_popular; });
    planOptions(view.first, shown, '', first ? first.key : '');
    planOptions(view.popular, shown, 'None', popular ? popular.key : '');
    view.first.disabled = view.popular.disabled = !shown.length;
    view.rows.forEach(function (row) {
      var other = row.noteOther.querySelector('option') ? row.noteOther.value : row.noteWhen && row.noteWhen.other_than || '';
      planOptions(row.noteOther, shown, 'Not used', other);
    });
    renderVersions(view);
  }

  function planPicture(row, alt) {
    var key = row.media.value;
    row.preview.hidden = row.remove.hidden = !key;
    if (key) {
      var src = mediaSrc(key);
      if (row.preview.getAttribute('src') !== src) row.preview.setAttribute('src', src);
    } else row.preview.removeAttribute('src');
    row.preview.setAttribute('alt', alt || '');
  }

  function productRow(view, product) {
    var props = view.node.props || {};
    var shown = !props.products || props.products.indexOf(product.key) !== -1;
    var choice = clonePlanRow(view, '[data-l9-product-row]');
    var check = choice.querySelector('input');
    labelControl(choice, check, 'l9-show-product-' + product.key);
    choice.querySelector('label span').textContent = product.name;
    check.checked = shown;
    view.form.querySelector('[data-l9-products]').appendChild(choice);

    var item = clonePlanRow(view, '[data-l9-item-row]');
    item.setAttribute('data-l9-item', product.key);
    item.hidden = !shown;
    item.querySelector('legend').textContent = product.name;
    var saved = props.items && Object.prototype.hasOwnProperty.call(props.items, product.key) ? props.items[product.key] : {};
    var spans = props.dyn && props.dyn.vars && props.dyn.vars.spans || {};
    var row = { product: product, check: check, item: item, inputs: [], media: item.querySelector('[data-l9-media]'),
      preview: item.querySelector('img'), remove: item.querySelector('[data-l9-remove]') };
    item.querySelectorAll('[data-l9-copy]').forEach(function (group) {
      var key = group.getAttribute('data-l9-copy');
      var input = group.querySelector('textarea');
      var id = 'l9-item-' + product.key + '-' + key;
      labelControl(group, input, id);
      group.querySelector('[data-dyn-var-target]').setAttribute('data-dyn-var-target', id);
      if (key === 'name') input.setAttribute('placeholder', product.name);
      input.value = saved[key] || '';
      input.setAttribute('data-dyn-spans', JSON.stringify(matchingSpans(input.value, spans)));
      row.inputs.push({ key: key, input: input });
    });
    row.noteWhen = saved.note_when;
    row.noteHide = [];
    item.querySelectorAll('[data-l9-note-hide-choice]').forEach(function (input) {
      var choice = input.getAttribute('data-l9-note-hide-choice');
      labelControl(input.parentNode.parentNode, input, 'l9-note-' + product.key + '-hide-' + choice);
      input.checked = (saved.note_hide || []).indexOf(choice) !== -1;
      row.noteHide.push(input);
    });
    row.noteOther = item.querySelector('[data-l9-note-other]');
    labelControl(row.noteOther.parentNode, row.noteOther, 'l9-note-' + product.key + '-other');
        row.media.value = saved.media || '';
    planPicture(row, saved.media_alt || saved.name || product.name);
    function pictureChanged() {
      row.media.dispatchEvent(new Event('change', { bubbles: true }));
    }
    item.querySelector('[data-l9-choose]').addEventListener('click', function () {
      openMediaPicker({ input: row.media, onpick: pictureChanged });
    });
    row.remove.addEventListener('click', function () { row.media.value = ''; pictureChanged(); });
    view.form.querySelector('[data-l9-items]').appendChild(item);
    return row;
  }

  function renderPlanProducts(view) {
    view.source = view.root.querySelector('#l9-source').value;
    view.mode = view.root.querySelector('#l9-mode').value;
    view.form.querySelector('[data-l9-products]').textContent = '';
    view.form.querySelector('[data-l9-items]').textContent = '';
    view.rows = (sourceProducts(view.source, view.mode) || []).map(function (product) { return productRow(view, product); });
    view.root.querySelectorAll('[data-l9-mode-only]').forEach(function (row) {
      row.hidden = row.getAttribute('data-l9-mode-only') !== view.mode;
    });
    renderPlanChoices(view);
    renderTimed(view);
  }

  function populatePlans(node, root) {
    var form = root.querySelector('[data-l9-plans-settings]');
    if (!form.firstChild) {
      form.appendChild(root.querySelector('[data-l9-plans-form]').content.cloneNode(true));
      var markChoice = function (event) {
        if (event.target.tagName === 'SELECT') event.target.l9Edited = true;
      };
      form.addEventListener('input', markChoice);
      form.addEventListener('change', markChoice);
      form.querySelector('#l9-timed-list').addEventListener('change', function () { if (planView) showTimers(planView); });
      form.querySelector('#l9-timed-timer').addEventListener('change', function () { if (planView) timedStatus(planView); });
    }
    loadPlanVersions();
    planView = { node: node, root: root, form: form, first: form.querySelector('#l9-picked-first'), popular: form.querySelector('#l9-most-popular'),
      timedList: form.querySelector('#l9-timed-list'), timedTimer: form.querySelector('#l9-timed-timer') };
    renderPlanProducts(planView);
  }

  // Unlisted items and custom picture descriptions still own their stored
  // spans. Editable fields participate in the same merge as the Checkout copy.
  function preparePlanItems(view, props, fields) {
    var items = Object.assign(Object.create(null), props.items);
    view.rows.forEach(function (row) {
      var key = row.product.key;
      var saved = items[key] || {};
      var item = {};
      if (row.media.value) {
        item.media = row.media.value;
        if (saved.media_alt && saved.media_alt !== (saved.name || row.product.name)) item.media_alt = saved.media_alt;
      } else if (!saved.media && saved.media_alt) item.media_alt = saved.media_alt;
      var when = readNoteWhen(row);
      if (when) item.note_when = when;
      var hide = row.noteHide.filter(function (input) { return input.checked; }).map(function (input) {
        return input.getAttribute('data-l9-note-hide-choice');
      });
      if (hide.length) item.note_hide = hide;
      items[key] = item;
      row.inputs.forEach(function (field) {
        fields.push({ key: field.key, input: field.input, item: item, savedText: saved[field.key],
          spans: JSON.parse(field.input.getAttribute('data-dyn-spans') || '{}') });
      });
    });
    return items;
  }

  function collectPlans(view, props, items) {
    collectTimed(view, props);
    var filterChanged = false;
    view.rows.forEach(function (row) {
      var key = row.product.key;
      var item = items[key];
      if (item.media && !item.media_alt) item.media_alt = item.name || row.product.name;
      if (!Object.keys(item).length) delete items[key];
      planPicture(row, item.media_alt);
      if (row.item.hidden !== !row.check.checked) filterChanged = true;
      row.item.hidden = !row.check.checked;
    });
    if (Object.keys(items).length) props.items = items;
    else delete props.items;

    var shown = shownProducts(view).map(function (product) { return product.key; });
    if (view.rows.length && shown.length === view.rows.length) delete props.products;
    else if (filterChanged) props.products = shown;
    if (planChoiceEdited(view.first) && view.first.value) props.picked_first = view.first.value;
    if (planChoiceEdited(view.popular)) {
      if (view.popular.value) props.most_popular = view.popular.value;
      else delete props.most_popular;
    }
    var variants = props.picked_first_by_variant || [];
    var versionsChanged = false;
    var clearedUnused = false;
    view.variants.forEach(function (row) {
      if (!planChoiceEdited(row.select)) return;
      variants = variants.filter(function (entry) { return entry.label !== row.label; });
      if (row.select.value) variants.push({ label: row.label, product: row.select.value });
      else if (sectionVersions.labels.indexOf(row.label) === -1) clearedUnused = true;
      versionsChanged = true;
    });

    var source = view.root.querySelector('#l9-source').value;
    var mode = props.mode || defaults.mode;
    var scopeChanged = view.source !== source || view.mode !== mode;
    if (scopeChanged) {
      var products = sourceProducts(source, mode);
      if (products) {
        var eligible = products.map(function (product) { return product.key; });
        // Related offers can share keys. A different set of products starts with all shown.
        if (props.products && props.products.length) {
          var retained = eligible.filter(function (key) { return props.products.indexOf(key) !== -1; });
          if (retained.length && retained.length < eligible.length) props.products = retained;
          else delete props.products;
        }
        shown = props.products || eligible;
        filterChanged = true;
      } else if (view.mode !== mode) {
        // Buy and One-tap use disjoint products even while the source is loading.
        if (props.products && props.products.length) delete props.products;
        shown = [];
        filterChanged = true;
      }
    }
    if (filterChanged) {
      if (shown.indexOf(props.picked_first) === -1) delete props.picked_first;
      if (shown.indexOf(props.most_popular) === -1) delete props.most_popular;
      // A retired version stays editable until its operator chooses Same as above.
      variants = variants.filter(function (entry) {
        return shown.indexOf(entry.product) !== -1 || sectionVersions.labels.indexOf(entry.label) === -1;
      });
    }
    if (versionsChanged || filterChanged) {
      if (variants.length) props.picked_first_by_variant = variants;
      else delete props.picked_first_by_variant;
    }
    if (scopeChanged) renderPlanProducts(view);
    else if (filterChanged) renderPlanChoices(view);
    else if (clearedUnused) renderVersions(view);
  }`;
