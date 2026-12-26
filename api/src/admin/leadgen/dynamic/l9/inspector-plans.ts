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
const plansSettingsScript = (v2: boolean) => `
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
    var born = String(performance.timeOrigin), first = sessionStorage.getItem('t30') || born;
    if (list && !timer) sessionStorage.setItem('t30', first);
    if (!list || !timer && first !== born) delete props.timed_list;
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
    var shown = shownProducts(view);${v2 ? `
    if (view.root.checkoutCompare) view.root.checkoutCompare(shown);` : ""}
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

export const PLANS_SETTINGS_SCRIPT = plansSettingsScript(false);
export const PLANS_SETTINGS_V2_SCRIPT = plansSettingsScript(true);

// Used only by the V2 inspector. These actions also edit adjacent Studio nodes or need a measured canvas height.
export const PLAN_PLACEMENT_SCRIPT = `(function () {
  var api = window.__LG_INSPECTOR__;
  if (!api || typeof api.action !== 'function' || typeof api.on !== 'function') return;
  // Every panel with these two rows (Plan cards, Checkout, Get the app); the one on screen shows what its part stores.
  function rowOf(action) {
    var button = Array.prototype.find.call(document.querySelectorAll('[data-insp-action="' + action + '"]'), function (el) {
      var panel = el.closest('[data-insp-entry]');
      return panel && !panel.hidden;
    });
    return button ? button.closest('[data-insp-control]') : null;
  }
  if (!document.querySelector('[data-insp-action="plan-height"]')) return;
  var heights = { Small: 'small', Medium: 'medium', Large: 'large' };
  var custom = 'Custom (drag the edge)';
  var yes = 'Yes (up to 3 in a row)';

  function selected() { return api.studio && api.studio.selected && api.studio.selected(); }
  function option(field, label) {
    return Array.prototype.find.call(field.querySelectorAll('[data-insp-option]'), function (button) {
      return button.getAttribute('data-insp-option') === label;
    });
  }
  function refresh() {
    var node = selected();
    if (!node && typeof activeRecord !== 'undefined') node = activeRecord;
    var heightField = rowOf('plan-height'), rowField = rowOf('plan-side-by-side');
    if (!node || !heightField || !rowField) return;
    var heightId = heightField.getAttribute('data-insp-control');
    var height = node.design_overrides && node.design_overrides.size && node.design_overrides.size.height;
    var customPx = height && typeof height === 'object' && typeof height.custom_px === 'number';
    var caption = height === undefined ? 'Auto' : customPx ? custom
      : Object.keys(heights).find(function (key) { return heights[key] === height; });
    var kept = heightField.querySelector('[data-insp-custom-kept]');
    if (kept) kept.parentNode.removeChild(kept);
    press(heightField, caption);
    if (caption === undefined) showCustom(heightId, heightField, node, height);
    var resize = option(heightField, custom);
    // Only the Studio's active canvas handles can set custom_px (ui-section-studio.ts:8677, 9272).
    resize.disabled = typeof isSizeConsumingType !== 'function' || !isSizeConsumingType(node.type);
    resize.title = (customPx ? String(height.custom_px) + ' px. ' : '') + (resize.disabled
      ? 'Canvas resizing is unavailable for this part.' : 'Drag the top or bottom edge of the part on the canvas.');

    var ref = typeof findRef === 'function' && typeof nodeRowId === 'function' && findRef(node.question_id);
    var next = ref && ref.list[ref.index + 1];
    var currentRow = ref && nodeRowId(node);
    var together = !!(next && currentRow && currentRow === nodeRowId(next));
    press(rowField, together ? yes : 'No');
    // Z1 (review A2): "Yes" is offered only when the Studio's row rules (joinRowBeside) accept it; otherwise it is
    // disabled with the reason under the chips (the wording of widgets/r6/m03.ts), never a silent refusal elsewhere.
    var reason = together ? '' : joinRefusal(ref, node, next);
    var join = option(rowField, yes);
    join.disabled = !!reason;
    join.title = reason;
    var help = rowField.querySelector('[data-plan-row-note]');
    if (!help) {
      help = rowField.appendChild(document.createElement('p'));
      help.className = 'form-help';
      help.setAttribute('data-plan-row-note', '');
      help.setAttribute('role', 'status');
    }
    help.textContent = reason;
    help.hidden = !reason;
    // Z5 (owner rule for prerequisite rows): a reason comes with the action that makes "Yes" possible, as a button
    // that performs it through the same Studio row rules.
    var fix = reason ? joinFix(ref, node, next) : null;
    if (fix) {
      help.appendChild(document.createTextNode(' '));
      var button = help.appendChild(document.createElement('button'));
      button.type = 'button';
      button.className = 'btn btn-sm btn-secondary';
      button.setAttribute('data-plan-row-fix', '');
      button.textContent = fix.label;
      button.addEventListener('click', function () {
        if (selected() !== node) return;
        flush(node);
        fix.run();
        if (selected() !== node && api.studio && api.studio.select) api.studio.select(node.question_id);
        if (api.studio && api.studio.afterModelChange) api.studio.afterModelChange();
        refresh();
      });
    }
  }
  function partName(item) {
    return typeof typeLabel === 'function' ? typeLabel(item.type) : item.type;
  }
  function joinFix(ref, node, next) {
    if (!next || !eligible(node)) return null;
    if (!eligible(next)) {
      // The next Studio part further down moves up beside this one (joinRowBeside relocates it right after this part).
      var candidate = ref.list.slice(ref.index + 2).find(eligible);
      if (!candidate || (nodeRowId(candidate) && nodeRowId(candidate) !== nodeRowId(node))) return null;
      return { label: 'Move \u201c' + partName(candidate) + '\u201d up beside this part',
        run: function () { joinRowBeside(candidate.question_id, node.question_id, 'right'); } };
    }
    var row = nodeRowId(node), nextRow = nodeRowId(next);
    if (row && nextRow && row !== nextRow) {
      return { label: 'Take the next part out of its row', run: function () { leaveRow(next.question_id); } };
    }
    if (row || nextRow) {
      return row ? { label: 'Take this part out of its row', run: function () { leaveRow(node.question_id); } }
        : { label: 'Take the next part out of its row', run: function () { leaveRow(next.question_id); } };
    }
    return null;
  }
  function eligible(item) {
    return typeof placementEligible !== 'function' || placementEligible(item);
  }
  function joinRefusal(ref, node, next) {
    if (!next) return 'Add a part below this one to place them side by side.';
    if (!eligible(node)) return 'This part\u2019s position is set in the Quote Builder, so it cannot sit in a row.';
    if (!eligible(next)) return 'The next part\u2019s position is set in the Quote Builder, so it cannot sit in a row.';
    var row = nodeRowId(node), nextRow = nodeRowId(next);
    if (row && nextRow && row !== nextRow) return 'These parts belong to different rows. Take one out of its row first.';
    var shared = row || nextRow;
    var members = 0;
    if (shared) ref.list.forEach(function (item) { if (nodeRowId(item) === shared) members++; });
    if (shared && members >= 3) return 'A row holds at most 3 parts side by side. This row is full.';
    return '';
  }
  function flush(node) {
    // Preserve pending fields before a Studio gesture takes its history snapshot (the Studio's swapType does this too).
    if (api.collect(node).changed) api.select(node);
  }
  api.action('plan-height', function (ctx) {
    var node = selected();
    if (!node || node !== ctx.record) return;
    if (ctx.caption === custom) {
      if (typeof showRefusal === 'function') showRefusal('Drag the top or bottom edge of the selected part on the canvas.');
      return;
    }
    var current = node.design_overrides && node.design_overrides.size && node.design_overrides.size.height;
    var preset = heights[ctx.caption];
    if ((!preset && ctx.caption !== 'Auto') || current === preset) return;
    flush(node);
    // ui-section-studio.ts:11239–11249, 11266–11275 handle the stored height and Undo.
    if (preset) setHeightPreset(preset);
    else resetHeightCustom();
    refresh();
  });
  api.action('plan-side-by-side', function (ctx) {
    var node = selected();
    if (!node || node !== ctx.record || typeof findRef !== 'function' || (ctx.caption !== yes && ctx.caption !== 'No')) return;
    var ref = findRef(node.question_id);
    var next = ref && ref.list[ref.index + 1];
    if (!next) return;
    var currentRow = nodeRowId(node);
    var nextRow = nodeRowId(next);
    var together = !!currentRow && currentRow === nextRow;
    if (together === (ctx.caption === yes)) return;
    if (currentRow && nextRow && !together) {
      showRefusal('These parts belong to different rows. Take one out of its row first.');
      return;
    }
    flush(node);
    // Use the canvas row rules (ui-section-studio.ts:7355–7416), including eligibility, capacity and orphan cleanup.
    if (together) {
      var previous = ref.list[ref.index - 1];
      // Split between this part and the next. In a row of three the two still-adjacent members stay together.
      leaveRow(previous && nodeRowId(previous) === currentRow ? next.question_id : node.question_id);
      ctx.studio.afterModelChange();
    } else if (currentRow) {
      joinRowBeside(next.question_id, node.question_id, 'right');
      if (selected() !== node) ctx.studio.select(node.question_id);
    } else {
      joinRowBeside(node.question_id, next.question_id, 'left');
    }
    refresh();
  });
  api.on('populate', refresh);
}());`;

// V2 keeps the existing group as the source of offer, product, variant and timer
// choices. Its collector and variable picker still receive their original inputs.
// WI-37: the prototype's row is a sentence with the picked timer's name; a timer the quote doesn't list has no name to
// show. Shared by the Plan cards row and the payment-only Checkout (inspector/spec/parts-offers.ts).
export const TIMED_SENTENCE_SCRIPT = `function timedSentence(timed) {
    var select = timed.querySelector('#l9-timed-timer');
    var timer = Array.prototype.filter.call(select.querySelectorAll('option'), function (option) {
      return option.value && option.value === select.value && option.textContent !== 'Custom (kept)';
    })[0];
    return 'Sale price until ' + (timer ? timer.textContent : 'a timer') + ' ends';
  }`;

export const PLAN_CARDS_WIDGET_SCRIPT = String.raw`(function () {
  ${TIMED_SENTENCE_SCRIPT}
  if (typeof widgets === 'undefined' || !widgets.checkout) return;
  var adapter = widgets.checkout, populate = adapter.populate, collect = adapter.collect;
  var entry = 'part-plan-cards/', anchor = entry + 'content/offer-from';
  var detail = 'content/one-plan-more-settings-4-week/';

  function add(parent, tag, text) {
    var el = parent.appendChild(document.createElement(tag));
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function children(root, selector) { return Array.prototype.slice.call(root.querySelectorAll(selector)); }
  function field(view, name) { return view.ctx.covered[entry + name]; }
  function surface(view, name) {
    var row = field(view, name);
    if (!row) return null;
    var host = row.querySelector('[data-plan-editor]');
    if (!host) {
      var label = row.querySelector('.form-label');
      if (label && label.parentNode !== row) row.appendChild(label);
      Array.prototype.slice.call(row.children).forEach(function (child) {
        if (child !== label && !child.hasAttribute('data-lg-source')) row.removeChild(child);
      });
      host = add(row, 'div');
      host.setAttribute('data-plan-editor', '');
    }
    host.textContent = '';
    return host;
  }
  function table(view, name) {
    var body = field(view, name).querySelector('tbody');
    body.textContent = '';
    return body;
  }
  function button(parent, label, action, selected) {
    var el = add(parent, 'button', label);
    el.setAttribute('type', 'button');
    el.className = 'btn btn-sm btn-outline';
    if (selected !== undefined) el.setAttribute('aria-pressed', String(selected));
    el.addEventListener('click', function (event) { event.stopPropagation(); action(el); });
    return el;
  }
  function touch(view, input) {
    if (input) view.slot.checkoutInputs.add(input);
    window.__LG_INSPECTOR__.onInput(anchor);
  }
  function linkChange(view, target, input, copy) {
    function changed(event) {
      event.stopPropagation();
      copy();
      if (input && input.tagName === 'SELECT') input.l9Edited = true;
      touch(view, input);
    }
    target.addEventListener('input', changed);
    target.addEventListener('change', changed);
  }
  function choice(select, value, label, disabled) {
    var el = add(select, 'option', label);
    el.value = value;
    el.disabled = !!disabled;
  }
  function choices(host, label, input, value, change) {
    var select = add(host, 'select');
    select.className = 'form-select';
    select.setAttribute('aria-label', label);
    select.setAttribute('data-insp-input', '');
    var list = children(input, 'option');
    list.forEach(function (o) { choice(select, o.value, o.textContent, o.disabled || o.textContent === 'Custom (kept)'); });
    if (value && !list.some(function (o) { return o.value === value; })) choice(select, value, 'Custom (kept)', true);
    select.value = value;
    select.disabled = input.disabled;
    select.addEventListener('change', function (event) { event.stopPropagation(); change(select.value); });
    return select;
  }
  function copyField(view, host, input, label) {
    var shown = input.cloneNode(false);
    shown.setAttribute('id', view.slot.inspectorIdPrefix + 'edit-' + input.id);
    shown.setAttribute('aria-label', label);
    shown.setAttribute('data-insp-input', '');
    shown.value = input.value;
    host.appendChild(shown);
    var group = input.closest('.form-group');
    var picker = group && group.querySelector('[data-dyn-var-target]');
    if (picker) {
      var plus = host.appendChild(picker.cloneNode(true));
      plus.setAttribute('data-dyn-var-target', shown.id);
      if (view.ctx.quoteId !== null) plus.setAttribute('data-quote-id', String(view.ctx.quoteId));
    }
    linkChange(view, shown, input, function () {
      input.value = shown.value;
      input.setAttribute('data-dyn-spans', shown.getAttribute('data-dyn-spans') || '{}');
      view.editedCopies.set(shown, input);
    });
  }
  function legacyCopy(row, key) { return row.querySelector('[data-l9-copy="' + key + '"]').querySelector('textarea'); }
  function selectValue(view, select, value) {
    select.value = value;
    select.l9Edited = true;
    touch(view, select);
  }
  function planChips(view, name, input, saved) {
    var host = surface(view, 'content/' + name);
    var opts = children(input, 'option');
    var kept = saved && !opts.some(function (option) { return option.value === saved; });
    opts.forEach(function (option) {
      var el = button(host, option.textContent, function () {
        selectValue(view, input, option.value);
        planChips(view, name, input, option.value);
      }, !kept && option.value === input.value);
      el.disabled = input.disabled || option.disabled;
    });
    if (kept) button(host, 'Custom (kept)', function () {}, true).disabled = true;
  }
  function productRows(view) {
    return children(view.backing, '[data-l9-item]').map(function (item) {
      var key = item.getAttribute('data-l9-item');
      return { key: key, name: item.querySelector('legend').textContent, item: item,
        check: view.backing.querySelector('#l9-show-product-' + key) };
    });
  }
  function inOrder(values, order) {
    if (!order) return values.slice();
    return order.filter(function (key, i) { return values.indexOf(key) !== -1 && order.indexOf(key) === i; })
      .concat(values.filter(function (key) { return order.indexOf(key) === -1; }));
  }
  function move(view, from, to) {
    var keys = view.rows.map(function (row) { return row.key; });
    var start = keys.indexOf(from), end = keys.indexOf(to);
    if (start < 0 || end < 0 || start === end) return;
    keys.splice(end, 0, keys.splice(start, 1)[0]);
    view.order = keys;
    view.orderEdited = true;
    touch(view);
    drawRows(view);
  }
  function orderChoices(view) {
    var host = surface(view, 'content/order');
    ['As listed above', 'Drag to reorder'].forEach(function (label, index) {
      button(host, label, function () {
        if (view.drag === !!index) return;
        view.drag = !!index;
        if (!view.drag && view.order) { view.order = null; view.orderEdited = true; touch(view); }
        drawRows(view);
      }, view.drag === !!index);
    });
  }
  function drawRows(view) {
    var natural = productRows(view);
    var byKey = new Map(natural.map(function (row) { return [row.key, row]; }));
    var props = view.slot.checkoutDraft.props || {};
    var keys = natural.map(function (row) { return row.key; });
    if (view.order === undefined && keys.length) {
      var saved = props.products || [];
      var known = saved.filter(function (key) { return byKey.has(key); });
      var listed = keys.filter(function (key) { return known.indexOf(key) !== -1; });
      view.order = JSON.stringify(known) === JSON.stringify(listed) ? null : known;
      view.drag = !!view.order;
    }
    view.rows = inOrder(keys, view.order).map(function (key) { return byKey.get(key); });
    if (!byKey.has(view.selected)) view.selected = byKey.has(props.picked_first) ? props.picked_first : view.rows[0] && view.rows[0].key;
    var body = table(view, 'content/plans-shown');
    var columns = children(body.parentNode, 'th');
    view.rows.forEach(function (row, index) {
      var tr = add(body, 'tr');
      tr.setAttribute('data-plan-key', row.key);
      var checkbox = add(add(tr, 'td'), 'input');
      checkbox.setAttribute('type', 'checkbox');
      checkbox.setAttribute('aria-label', 'Show ' + row.name);
      checkbox.checked = row.check.checked;
      linkChange(view, checkbox, row.check, function () { row.check.checked = checkbox.checked; });
      var pick = button(add(tr, 'td'), row.name, function () { view.selected = row.key; drawDetails(view, row); }, row.key === view.selected);
      if (view.drag) {
        tr.setAttribute('draggable', 'true');
        tr.addEventListener('dragstart', function (event) { view.dragFrom = row.key; if (event.dataTransfer) event.dataTransfer.setData('text/plain', row.key); });
        tr.addEventListener('dragover', function (event) { if (view.dragFrom) event.preventDefault(); });
        tr.addEventListener('drop', function (event) { event.preventDefault(); move(view, view.dragFrom, row.key); view.dragFrom = null; });
        tr.addEventListener('dragend', function () { view.dragFrom = null; });
        pick.title = 'Drag to reorder, or use Alt and an arrow key';
        pick.addEventListener('keydown', function (event) {
          if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
          var next = view.rows[index + (event.key === 'ArrowUp' ? -1 : 1)];
          if (next) { event.preventDefault(); move(view, row.key, next.key); }
        });
      }
      ['name', 'note', 'badge', 'ribbon'].forEach(function (key, col) {
        copyField(view, add(tr, 'td'), legacyCopy(row.item, key), columns[col + 2].textContent + ' · ' + row.name);
      });
    });
    var planField = field(view, 'content/plans-shown');
    var addPlan = planField.querySelector('[data-plan-add]');
    if (!addPlan) { addPlan = add(planField, 'div'); addPlan.setAttribute('data-plan-add', ''); }
    addPlan.textContent = '';
    var hidden = view.rows.filter(function (row) { return !row.check.checked; });
    var label = '+ Show another plan from this offer';
    var show = button(addPlan, label, function () {
      var select = add(addPlan, 'select');
      select.setAttribute('aria-label', label);
      choice(select, '', 'Choose a plan', true);
      hidden.forEach(function (row) { choice(select, row.key, row.name); });
      select.value = ''; show.disabled = true; select.focus();
      select.addEventListener('change', function (event) {
        event.stopPropagation();
        var row = byKey.get(select.value);
        if (row) { row.check.checked = true; touch(view, row.check); }
      });
    });
    show.disabled = !hidden.length;
    orderChoices(view);
    drawDetails(view, byKey.get(view.selected));
    planChips(view, 'picked-first', view.backing.querySelector('#l9-picked-first'), props.picked_first);
    planChips(view, 'most-popular', view.backing.querySelector('#l9-most-popular'), props.most_popular);
    drawVersions(view);
  }
  function drawVersions(view) {
    var props = view.slot.checkoutDraft.props || {};
    var versions = table(view, 'content/per-a-b-version/versions');
    var shown = view.rows.filter(function (row) { return row.check.checked; }).map(function (row) { return row.name; }).join(', ');
    children(view.backing, '[data-l9-variant]').forEach(function (item) {
      var label = item.getAttribute('data-l9-variant'), original = item.querySelector('select');
      var version = (props.picked_first_by_variant || []).find(function (v) { return v.label === label; });
      var tr = add(versions, 'tr');
      add(tr, 'td', label);
      add(tr, 'td', shown);
      choices(add(tr, 'td'), 'Picked first for ' + label, original, version ? version.product : original.value,
        function (value) { selectValue(view, original, value); });
    });
    var versionField = field(view, 'content/per-a-b-version/versions');
    var status = versionField.querySelector('[role="status"]');
    if (!status) { status = add(versionField, 'p'); status.setAttribute('role', 'status'); }
    var legacyStatus = view.backing.querySelector('[data-l9-versions-status]');
    status.textContent = legacyStatus.textContent;
    status.hidden = legacyStatus.hidden;
  }
  function drawDetails(view, row) {
    var heading = surface(view, detail + 'heading-above-the-card');
    var summary = surface(view, detail + 'name-in-the-order-summary');
    var picture = surface(view, detail + 'picture');
    var alt = surface(view, detail + 'picture-description');
    var toggle = surface(view, detail + 'show-the-line-under-the-name-only-after-the-visitor-picks-an');
    var other = surface(view, detail + 'another-plan-than');
    var hide = surface(view, detail + 'hide-the-line-while');
    var group = heading.closest('details');
    if (group) group.querySelector('summary').textContent = row ? 'One plan, more settings (' + row.name + ')' : 'One plan, more settings';
    if (!row) return;
    children(field(view, 'content/plans-shown'), '[data-plan-key]').forEach(function (tr) {
      tr.querySelector('button').setAttribute('aria-pressed', String(tr.getAttribute('data-plan-key') === row.key));
    });
    copyField(view, heading, legacyCopy(row.item, 'heading'), 'Heading above the card');
    copyField(view, summary, legacyCopy(row.item, 'summary_name'), 'Name in the order summary');
    var path = 'props.items.' + row.key + '.media_alt';
    var description = add(alt, 'input');
    description.className = 'form-input';
    description.setAttribute('aria-label', 'Picture description');
    description.setAttribute('data-insp-input', '');
    description.value = (view.descriptions.has(path) ? view.descriptions.get(path) : readPath(view.slot.checkoutDraft, path)) || '';
    linkChange(view, description, null, function () { view.descriptions.set(path, description.value || undefined); });
    var media = row.item.querySelector('[data-l9-media]');
    ['Upload', 'Library', 'Create with AI', 'Remove'].forEach(function (label, index) {
      // L6b-31 (widgets/ai-pictures.ts) names the dialog's Library button [data-picture-library].
      var trigger = ['[data-ai-upload]', '[data-picture-library]', '[data-ai-create]'][index];
      var el = button(picture, label, function () {
        if (label === 'Remove') { media.value = ''; view.descriptions.delete(path); touch(view, media); drawDetails(view, row); return; }
        if (typeof openMediaPicker !== 'function') return;
        openMediaPicker({ input: media, onpick: function () {
          if (view.slot.planCardsView === view && view.session === inputSessions[anchor] && media.closest('[data-plan-cards-backing]') === view.backing) {
            touch(view, media);
            if (view.selected === row.key) drawDetails(view, row);
          }
        } });
        var action = document.querySelector('#lg-media-picker ' + trigger);
        if (action && label !== 'Create with AI') {
          var tab = action.closest('[role="tabpanel"]');
          if (tab) document.getElementById(tab.getAttribute('aria-labelledby')).click();
          action.click();
        }
      });
      if (label === 'Remove') el.disabled = !media.value;
      else if (label === 'Create with AI') { var ai = document.querySelector('#lg-media-picker ' + trigger); el.disabled = !!ai && ai.disabled; }
    });
    var original = row.item.querySelector('[data-l9-note-other]');
    var storedOther = view.otherThan.has(row.key) ? view.otherThan.get(row.key)
      : readPath(view.slot.checkoutDraft, 'props.items.' + row.key + '.note_when.other_than');
    var check = add(toggle, 'input');
    check.setAttribute('type', 'checkbox');
    check.setAttribute('role', 'switch');
    check.setAttribute('aria-label', 'Show the line under the name only after the visitor picks another plan');
    check.checked = !!storedOther;
    var select = choices(other, '… another plan than', original, storedOther || '', function (value) {
      view.otherThan.set(row.key, value);
      check.checked = !!value;
      select.disabled = !check.checked;
      selectValue(view, original, value);
    });
    select.disabled = !check.checked;
    check.addEventListener('change', function (event) {
      event.stopPropagation();
      select.disabled = !check.checked;
      var shown = view.rows.filter(function (plan) { return plan.check.checked; });
      select.value = check.checked ? (row.check.checked ? row.key : shown[0] && shown[0].key || '') : '';
      view.otherThan.set(row.key, select.value);
      selectValue(view, original, select.value);
    });
    children(row.item, '[data-l9-note-hide-choice]').forEach(function (input) {
      var label = input.parentNode.parentNode.querySelector('label').textContent;
      button(hide, label, function (el) {
        input.checked = !input.checked;
        el.setAttribute('aria-pressed', String(input.checked));
        touch(view, input);
      }, input.checked);
    });
  }
  function drawTimed(view) {
    var host = surface(view, 'action/discount-while-a-timer-runs');
    var timed = view.backing.querySelector('[data-l9-timed]');
    children(timed, 'select').forEach(function (input) {
      var label = add(host, 'label', input.parentNode.querySelector('label').textContent);
      choices(label, label.textContent, input, input.value, function (value) {
        input.value = value;
        // Use the original listener for quote-scoped timer loading and the kept-list warning.
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
    });
    add(host, 'p', timed.querySelector('[role="status"]').textContent).setAttribute('role', 'status');
    host.parentNode.querySelector('.form-label').textContent = timedSentence(timed);
  }
  function keepSource(select) {
    children(select, 'option').forEach(function (option) {
      if (option.textContent === 'Saved choice') { option.textContent = 'Custom (kept)'; option.disabled = true; }
    });
  }
  function planPicks(record) {
    return { picked_first: readPath(record, 'props.picked_first'), most_popular: readPath(record, 'props.most_popular') };
  }
  adapter.populate = function (record, slot, ctx) {
    populate(record, slot, ctx);
    if (ctx.controlId !== anchor || !ctx.covered[entry + 'content/plans-shown'] || !slot.inspectorGroupDraft) return;
    var backing = slot.querySelector('[data-plan-cards-backing]');
    if (!backing) {
      backing = document.createElement('div');
      backing.hidden = true;
      backing.setAttribute('data-plan-cards-backing', '');
      while (slot.firstChild) backing.appendChild(slot.firstChild);
      slot.appendChild(backing);
      var source = slot.appendChild(backing.querySelector('#l9-source'));
      source.setAttribute('aria-label', 'Offer from');
      source.setAttribute('data-insp-input', '');
      slot.appendChild(backing.querySelector('#l9-source-status'));
      // The canvas can start the same cached GET before this slot opens (inspector.ts:126–151).
      function retryLoadingSource() {
        var current = slot.planCardsView;
        if (current && current.session === inputSessions[anchor] && slot.querySelector('#l9-source-status').textContent === 'Loading offers\u2026') {
          adapter.populate(draftRecord(current.session), slot, current.ctx);
        }
      }
      source.addEventListener('focus', retryLoadingSource);
      source.addEventListener('pointerdown', retryLoadingSource);
    }
    var old = slot.planCardsView;
    if (old && old.observer) old.observer.disconnect();
    var view = old && old.session === slot.checkoutSession ? old : {
      descriptions: new Map(), otherThan: new Map(), editedCopies: new Map(),
      visibility: new Map(), initialProducts: readPath(record, 'props.products'),
      initialVersions: readPath(record, 'props.picked_first_by_variant') || [], picks: planPicks(record)
    };
    view.session = slot.checkoutSession;
    view.slot = slot; view.backing = backing; view.ctx = ctx;
    slot.planCardsView = view;
    var sourceSelect = slot.querySelector('#l9-source');
    keepSource(sourceSelect);
    [['most-popular-text', 'popular-text'], ['unit-text', 'unit'], ['plans-label-read-aloud-by-screen-readers', 'plans-label']].forEach(function (pair) {
      var dest = surface(view, 'content/' + pair[0]);
      if (dest) copyField(view, dest, backing.querySelector('#l9-' + pair[1]), dest.parentNode.querySelector('.form-label').textContent);
    });
    drawRows(view);
    drawTimed(view);
    // These real controls are filled asynchronously by the offer, A/B and timer readers.
    if (typeof MutationObserver === 'function') {
      view.observer = new MutationObserver(function (changes) {
        if (slot.planCardsView !== view || view.session !== inputSessions[anchor]) return;
        var rows = false, timed = false, versions = false;
        changes.forEach(function (change) {
          var node = change.target;
          if (node === sourceSelect) keepSource(sourceSelect);
          else if (node.closest('[data-l9-timed]')) timed = true;
          else if (node.closest('[data-l9-products], #l9-picked-first')) rows = true;
          else if (node.closest('[data-l9-variants], [data-l9-versions-status]')) versions = true;
        });
        if (rows) drawRows(view);
        else if (versions) drawVersions(view);
        if (timed) drawTimed(view);
      });
      view.observer.observe(backing, { childList: true, subtree: true });
      view.observer.observe(sourceSelect, { childList: true });
    }
  };
  function collectProducts(view, record) {
    var natural = productRows(view).map(function (row) { return row.key; });
    var result = (view.initialProducts || natural).filter(function (key) { return view.visibility.get(key) !== false; });
    natural.forEach(function (key, i) {
      if (!view.visibility.get(key) || result.indexOf(key) !== -1) return;
      var next = natural.slice(i + 1).find(function (value) { return result.indexOf(value) !== -1; });
      result.splice(next === undefined ? result.length : result.indexOf(next), 0, key);
    });
    if (view.orderEdited) {
      var order = view.order || natural;
      var known = result.filter(function (key) { return natural.indexOf(key) !== -1; });
      known.sort(function (a, b) { return order.indexOf(a) - order.indexOf(b); });
      var index = 0;
      // A reorder moves displayed products only. Retired keys keep their slots.
      result = result.map(function (key) { return natural.indexOf(key) === -1 ? key : known[index++]; });
    }
    if (JSON.stringify(result) === JSON.stringify(natural) && JSON.stringify(result) !== JSON.stringify(view.initialProducts)) {
      delete record.props.products;
    } else record.props.products = result;
  }
  function collectNoteConditions(view, previous, record, inputs) {
    var notes = new Map();
    inputs.forEach(function (input) {
      if (!input.closest('[data-l9-note-when]')) return;
      var path = 'props.items.' + input.closest('[data-l9-item]').getAttribute('data-l9-item') + '.note_when';
      if (!notes.has(path)) notes.set(path, new Set());
      notes.get(path).add(input.hasAttribute('data-l9-note-other') ? 'other_than' : 'versions');
    });
    notes.forEach(function (fields, path) {
      var kept = cloneRecord(readPath(previous, path) || {});
      var loaded = readPath(view.session.owner.snapshot, path);
      fields.forEach(function (key) { writePath(kept, key, readPath(record, path + '.' + key), loaded); });
      writePath(record, path, Object.keys(kept).length ? kept : undefined);
    });
  }
  function collectVersions(view, previous, record, inputs, toggles) {
    var versions = inputs.filter(function (input) { return input.closest('[data-l9-variant]'); });
    if (!versions.length && !toggles.length) return;
    var rows = record.props.picked_first_by_variant || [];
    var prior = readPath(previous, 'props.picked_first_by_variant') || [];
    var byLabel = new Map(rows.map(function (row) { return [row.label, row]; }));
    if (toggles.length) {
      var edited = new Set(versions.map(function (input) { return input.closest('[data-l9-variant]').getAttribute('data-l9-variant'); }));
      prior.forEach(function (row) {
        if (!edited.has(row.label) && view.visibility.get(row.product) !== false && !byLabel.has(row.label)) byLabel.set(row.label, row);
      });
    }
    // The legacy selector removes and appends an edited row. Retain the saved
    // positions of existing labels, including one cleared and then restored.
    var ordered = [];
    view.initialVersions.concat(prior, rows).forEach(function (row) {
      if (!byLabel.has(row.label)) return;
      var edited = cloneRecord(row);
      edited.product = byLabel.get(row.label).product;
      ordered.push(edited);
      byLabel.delete(row.label);
    });
    if (ordered.length) record.props.picked_first_by_variant = ordered;
  }
  adapter.collect = function (record, slot, ctx) {
    var view = ctx.controlId === anchor && slot.planCardsView;
    var inputs = view ? Array.from(slot.checkoutInputs) : [];
    var previous = slot.checkoutDraft;
    collect(record, slot, ctx);
    if (!view) return;
    var sourceChanged = inputs.some(function (input) { return input.id === 'l9-source'; }) &&
      JSON.stringify(readPath(previous, 'props.source')) !== JSON.stringify(readPath(record, 'props.source'));
    var toggles = inputs.filter(function (input) { return input.closest('[data-l9-products]'); });
    if (sourceChanged) {
      view.initialProducts = readPath(record, 'props.products');
      view.initialVersions = readPath(record, 'props.picked_first_by_variant') || [];
      view.picks = planPicks(record);
      view.order = undefined; view.orderEdited = false; view.drag = false;
      view.visibility.clear(); view.otherThan.clear();
    } else {
      toggles.forEach(function (input) { view.visibility.set(input.id.slice('l9-show-product-'.length), input.checked); });
      Object.keys(view.picks).forEach(function (key) {
        var id = 'l9-' + key.replace('_', '-');
        if (inputs.some(function (input) { return input.id === id; })) view.picks[key] = record.props[key];
        // A source may no longer offer a stored first/popular plan. Editing
        // another product's visibility is not an edit to that saved choice.
        else if (toggles.length && view.picks[key] !== undefined && view.visibility.get(view.picks[key]) !== false) {
          record.props[key] = view.picks[key];
        }
      });
    }
    if (view.orderEdited || view.visibility.size) collectProducts(view, record);
    collectNoteConditions(view, previous, record, inputs);
    if (!sourceChanged) collectVersions(view, previous, record, inputs, toggles);
    view.descriptions.forEach(function (value, path) { writePath(record, path, value); });
    // mergeSpans can rename a token when two fields use the same picker ID.
    // Show its canonical text and span map before the next edit to that field.
    view.editedCopies.forEach(function (input, shown) {
      if (shown.value !== input.value) shown.value = input.value;
      var spans = input.getAttribute('data-dyn-spans');
      if (spans !== null && shown.getAttribute('data-dyn-spans') !== spans) shown.setAttribute('data-dyn-spans', spans);
    });
    view.editedCopies.clear();
    slot.checkoutDraft = cloneRecord(record);
    if (slot.inspectorGroupDraft) replaceFields(slot.inspectorGroupDraft, cloneRecord(record));
    if (sourceChanged || toggles.length) drawRows(view);
    if (sourceChanged) drawTimed(view);
  };
}());`;
