export const FLOW_READ_ERROR = "Settings not loaded. Reload the page.";

// Shared by the two independently mounted V2 scripts. Only successful links
// may supply a short warning. Never interpolate a transport error.
export const FLOW_MESSAGE = String.raw`function flowMessage(group, status, detail) {
  switch (group) {
    case 'read': return '${FLOW_READ_ERROR}';
    case 'pending': return 'Save not confirmed. Try again.';
    case 'save':
      if (status === 413) return 'Too many settings. Remove some, then save.';
      return detail || 'Not saved. Try again.';
    case 'empty': return 'Switch on Mark test visit or Start fresh.';
    case 'link':
      if (status === 404) return 'Switch this funnel on for a site first.';
      if (status === 503) return "Test links aren't set up yet.";
      if (status === 400 && detail) return 'Choose another offer.';
      return 'No test link. Try again.';
    case 'valid':
      // The server names the checkout and its repair. Show only these two known forms of a successful reply.
      if (/^(No checkout in this funnel can show the selected offer, so on|On) \u201c/.test(detail || '')) return detail;
      if (typeof detail === 'string' && detail.startsWith('No checkout in this funnel can show the selected offer')) {
        return 'No checkout supports this offer. Add a checkout for it or choose another offer.';
      }
      return detail ? 'This offer may not show. Check the checkout or choose another.' : 'Valid for 7 days.';
    case 'copy': return 'Could not copy; select the link and copy it.';
  }
}`;

// Quote V2 only. Keep the native Flow form and its listeners intact, including
// the widget that reclaims the same form for A/B > Names.
export const flowEditorScript = `(function () {
  var editor = document.getElementById('lg-quote-editor');
  var inspector = typeof window !== 'undefined' && window.__LG_INSPECTOR__;
  if (!editor || !inspector || !inspector.on) return;
  var flow = editor.querySelector('[data-l12-flow]');
  var visits = editor.querySelector('[data-insp-entry="fn-visits"]');
  var hostButton = editor.querySelector('[data-insp-host-save]');
  if (!flow || !visits || !hostButton || !inspector.screens || typeof MutationObserver !== 'function') return;

  // Only the form collects and saves these fields. Repaint from its mounted
  // inputs on selection, including when an inspector read finishes late.
  var adsId = 'fn-visits/from-the-link/keep-ad-details-for-90-days';
  var mirrors = {
    remember: 'fn-visits/progress/remember-progress',
    days: 'fn-visits/progress/keep-progress-for',
    ads: adsId,
    codes: 'fn-visits/from-the-link/apply-codes-from-the-link-promo-coupon-ref',
    test_all: 'scr-test-links/content/treat-every-visit-as-a-test'
  };
  var save = flow.querySelector('[data-l12-save]');
  var status = flow.querySelector('[data-l12-status]');
  // The native form remains usable in hosts without DOM insertion helpers.
  if (!save || !status || !flow.append || !hostButton.parentNode.after) return;
  var bar = document.createElement('div');
  if (!bar.append) return;
  bar.className = 'lg-insp-host-save lg-flow-save';
  bar.append(status, save);
  save.textContent = 'Save settings';
  var hostSave = hostButton.parentNode;
  var testEntry = editor.querySelector('[data-insp-entry="scr-test-links"]');
  var locked = !flow.syncSave;
  var fields = [];
  Object.keys(mirrors).forEach(function (key) {
    var field = editor.querySelector('[data-insp-control="' + mirrors[key] + '"]');
    if (!field) return;
    var source = field.querySelector('[data-insp-input]');
    var target = flow.querySelector('[name="' + key + '"]');
    field.flowInput = function () {
      if (key === 'days') source.value = target.value;
      else source.checked = target.checked;
      source.disabled = locked || target.disabled || field.hasAttribute('data-insp-unavailable');
    };
    function update() {
      if (locked) return;
      if (key === 'days') target.value = source.value;
      else target.checked = source.checked;
      flow.syncSave();
      if (key === 'remember') fields.forEach(function (paint) { paint(); });
    }
    source.addEventListener('input', update);
    source.addEventListener('change', update);
    fields.push(field.flowInput);
  });
  flow.lockFields = function (busy) {
    locked = busy || !!flow.flowUnloaded;
    fields.forEach(function (paint) { paint(); });
    if (testEntry) testEntry.inert = !!flow.flowUnloaded || (busy && !!flow.syncSave);
  };
  flow.lockFields(locked);

  var slot = visits.querySelector('[data-insp-widget-slot="funnel-board"]');
  function placeFlow() {
    if (!visits.hidden || (testEntry && !testEntry.hidden)) {
      if (bar.parentNode !== hostSave.parentNode) hostSave.after(bar);
    } else if (bar.parentNode !== flow) flow.appendChild(bar);
    // coverRows follows Links and From the link. The form itself must also
    // be reachable on Progress, without moving its controls on tab clicks.
    if (!visits.hidden && slot && slot.contains(flow)) visits.appendChild(flow);
  }
  inspector.on('populate', placeFlow);
  if (slot) new MutationObserver(placeFlow).observe(slot, { childList: true });
  placeFlow();

  var test = editor.querySelector('[data-insp-screen="scr-test-links"]');
  var progress = editor.querySelector('[data-insp-screen="fn-visits"]');
  if (test && progress) {
    test.before(progress);
    function expanded() { test.setAttribute('aria-expanded', test.getAttribute('aria-pressed')); }
    expanded();
    new MutationObserver(expanded).observe(test, { attributes: true, attributeFilter: ['aria-pressed'] });
    test.addEventListener('click', function (event) {
      if (test.getAttribute('aria-pressed') !== 'true') return;
      event.stopPropagation();
      progress.click();
    });
  }

  function caption(selector, text) {
    var el = editor.querySelector(selector);
    if (el) el.textContent = text;
  }
  caption('[data-insp-control$="/keep-ad-details-for-90-days"] .form-label', 'Remember ads');
  caption('[data-insp-control^="fn-visits/from-the-link/apply-codes"] .form-label', 'Apply link codes');
  caption('[data-insp-control$="/treat-every-visit-as-a-test"] .form-label', 'Test all visits');
  caption('[data-insp-control$="/mark-as-a-test-visit"] .form-label', 'Mark test visit');
  caption('[data-insp-control$="/force-a-product-offer"] .form-label', 'Force offer');
  caption('[data-insp-control^="scr-test-links/content/start-fresh"] .form-label', 'Start fresh');
  function addHint(selector, text) {
    var control = editor.querySelector(selector);
    if (!control) return;
    var hint = document.createElement('div');
    hint.className = 'form-help';
    hint.textContent = text;
    control.appendChild(hint);
  }
  addHint('[data-insp-control="' + adsId + '"]', 'Kept for 90 days.');
  addHint('[data-insp-control^="scr-test-links/content/start-fresh"]', 'Clears saved progress, answers and timers.');
  caption('[data-insp-entry="fn-visits"] [data-insp-tab-btn="Links to a screen"]', 'Screen links');
  caption('[data-l12-part="links"] .card-title', 'Screen links');
  var makeLink = editor.querySelector('[data-insp-action="test-link"]');
  if (makeLink) {
    makeLink.setAttribute('aria-label', makeLink.textContent);
    makeLink.textContent = 'Make test link';
    // Keep both actions in their bound control while aligning Copy with the URL.
    var actions = makeLink.closest('[data-insp-control]');
    var result = editor.querySelector('[data-insp-control="scr-test-links/content/test-link"]');
    var copy = makeLink.nextElementSibling;
    if (actions && result && copy) {
      var links = document.createElement('div');
      links.className = 'lg-test-links';
      actions.before(links);
      links.append(actions, result);
      copy.textContent = 'Copy link';
    }
  }
  caption('[data-l12-part="from-link"] caption', 'Link answers');
  caption('[for="l12-extra-click-ids"]', 'Extra click IDs');
  caption('#l12-click-help', 'Separate names with commas.');
  caption('[data-l12-no-sites]', 'Activate a site for links.');
  caption('[data-l12-no-questions]', 'Add a typed question first.');
  caption('[data-l12-no-screens]', 'Add a screen first.');
  caption('[data-l12-no-versions]', 'Add a funnel first.');
  caption('[data-l12-prefill-add]', '+ Add answer');
  caption('[data-l12-add]', '+ Add a link');

  var names = flow.querySelector('[data-l12-part="ab-names"]');
  var fold = document.createElement('details');
  var title = document.createElement('summary');
  title.textContent = 'A/B report names';
  fold.appendChild(title);
  fold.appendChild(names.querySelector('[data-l12-versions]'));
  fold.appendChild(names.querySelector('[data-l12-no-versions]'));
  names.appendChild(fold);
  fold.addEventListener('toggle', function () {
    if (fold.open) fold.scrollIntoView({ block: 'nearest' });
  });

  function screen(row) {
    if (row.querySelector('details')) return;
    var details = document.createElement('details');
    details.setAttribute('data-open-row', '');
    var summary = document.createElement('summary');
    var name = row.querySelector('[data-l12-screen-name]');
    name.title = name.textContent;
    summary.appendChild(name);
    var when = document.createElement('span');
    when.className = 'lg-flow-when';
    when.textContent = 'when';
    var state = document.createElement('span');
    state.className = 'lg-flow-state';
    summary.appendChild(state);
    details.appendChild(summary);
    details.appendChild(row.querySelector('[name="report_name"]').closest('label'));
    var show = row.querySelector('[data-l12-show]');
    show.querySelector('legend').textContent = 'Show when';
    details.appendChild(show);
    row.querySelector('[name="quiz_end"]').parentNode.lastChild.nodeValue = ' End quiz here';
    while (row.firstChild) details.appendChild(row.firstChild);
    row.appendChild(details);
    var back = row.querySelector('[name="back"]');
    back.querySelector('[value=":stay"]').textContent = 'Stay here';
    var match = row.querySelector('[name="show_match"]');
    match.options[0].textContent = 'All match';
    match.options[1].textContent = 'Any match';
    var matchBar = choiceBar(match, match.getAttribute('aria-label'));
    match.after(matchBar);
    var address = row.querySelector('[name="address"]');
    var end = row.querySelector('[name="quiz_end"]');
    function describe() {
      var parts = [];
      if (back.value) parts.push(back.value === ':stay' ? 'Stay' : 'Back to ' + back.options[back.selectedIndex].textContent);
      if (address.value.trim()) parts.push('/' + address.value.trim());
      if (end.checked) parts.push('ends quiz');
      state.textContent = parts.join(' · ');
      if (show.querySelector('[data-l12-rule]')) state.prepend(when, parts.length ? ' · ' : '');
    }
    row.addEventListener('input', describe);
    row.addEventListener('change', describe, true);
    new MutationObserver(describe).observe(show.querySelector('[data-l12-show-rows]'), { childList: true });
    describe();
    details.addEventListener('toggle', function () {
      if (details.open) details.scrollIntoView({ block: 'nearest' });
    });
  }

  var linksTab = visits.querySelector('[data-insp-tab="Links to a screen"]');
  function revealAudience() {
    var audience = flow.querySelector('[data-l12-link] .lg-insp-chips');
    if (!linksTab.hidden && audience) audience.scrollIntoView({ block: 'nearest' });
  }
  new MutationObserver(revealAudience).observe(linksTab, { attributes: true, attributeFilter: ['hidden'] });

  function choiceBar(select, name) {
    var bar = document.createElement('div');
    bar.className = 'lg-insp-chips';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', name);
    function paint() {
      Array.prototype.forEach.call(bar.children, function (button, index) {
        button.setAttribute('aria-pressed', String(index === select.selectedIndex));
      });
    }
    Array.prototype.forEach.call(select.options, function (option) {
      var button = document.createElement('button');
      button.type = 'button';
      button.textContent = option.textContent;
      button.addEventListener('click', function () {
        select.value = option.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      bar.appendChild(button);
    });
    bar.paint = paint;
    select.addEventListener('change', paint);
    paint();
    return bar;
  }

  // The select remains the source for collection, including closed rows.
  flow.syncBackChoice = function (rule) {
    var select = rule.querySelector('[name="rule_value"]');
    var bar = rule.querySelector('[data-l12-back-choice]');
    var fixed = rule.querySelector('[name="rule_field"]').value === 'dyn:l12:opened_with_back';
    if (fixed && !select.hidden && !bar) {
      bar = choiceBar(select, select.getAttribute('aria-label'));
      bar.setAttribute('data-l12-back-choice', '');
      select.after(bar);
    }
    if (bar) {
      bar.hidden = !fixed || select.hidden;
      if (!bar.hidden) bar.paint();
    }
  };
  Array.prototype.forEach.call(flow.querySelectorAll('[data-l12-rule]'), flow.syncBackChoice);

  function link(row) {
    var who = row.querySelector('[name="who"]');
    if (who.hidden) return;
    var label = who.parentNode;
    label.firstChild.nodeValue = 'Audience';
    row.querySelector('.form-help').textContent = 'Returning visitors have saved progress.';
    row.querySelector('div.form-label').textContent = 'Site links';
    who.hidden = true;
    label.after(choiceBar(who, 'Audience'));
    if (row.parentNode && row === row.parentNode.firstElementChild) revealAudience();
  }

  function rows(selector, decorate) {
    var host = flow.querySelector(selector);
    Array.prototype.forEach.call(host.children, decorate);
    new MutationObserver(function (changes) {
      changes.forEach(function (change) {
        Array.prototype.forEach.call(change.addedNodes, function (node) {
          if (node.nodeType === 1) decorate(node);
        });
      });
    }).observe(host, { childList: true });
  }
  rows('[data-l12-screens]', screen);
  rows('[data-l12-links]', link);
}());`;
