// Quote V2 only. Keep the native Flow form and its listeners intact, including
// the widget that reclaims the same form for A/B > Names.
export const flowEditorScript = `(function () {
  var editor = document.getElementById('lg-quote-editor');
  var inspector = window.__LG_INSPECTOR__;
  if (!editor || !inspector || !inspector.on) return;
  var flow = editor.querySelector('[data-l12-flow]');
  var visits = editor.querySelector('[data-insp-entry="fn-visits"]');
  if (!flow || !visits) return;

  var slot = visits.querySelector('[data-insp-widget-slot="funnel-board"]');
  function placeFlow() {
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
  var makeLink = editor.querySelector('[data-insp-action="test-link"]');
  if (makeLink) {
    makeLink.setAttribute('aria-label', makeLink.textContent);
    makeLink.textContent = 'Make test link';
  }
  caption('[data-l12-part="from-link"] caption', 'Link answers');
  caption('[for="l12-extra-click-ids"]', 'Extra click IDs');
  caption('#l12-click-help', 'Separate names with commas.');
  caption('[data-l12-no-sites]', 'Activate a site for links.');
  caption('[data-l12-no-questions]', 'Add a typed question first.');
  caption('[data-l12-no-screens]', 'Add a screen first.');
  caption('[data-l12-no-versions]', 'Add a funnel first.');
  flow.querySelector('[data-l12-prefill-add]').lastChild.nodeValue = 'Add answer';

  var names = flow.querySelector('[data-l12-part="ab-names"]');
  var fold = document.createElement('details');
  var title = document.createElement('summary');
  title.textContent = 'A/B report names';
  fold.appendChild(title);
  fold.appendChild(names.querySelector('[data-l12-versions]'));
  fold.appendChild(names.querySelector('[data-l12-no-versions]'));
  names.appendChild(fold);

  function refresh(row) {
    var state = row.querySelector('[data-flow-state]');
    if (!state) return;
    var back = row.querySelector('[name="back"]');
    var address = row.querySelector('[name="address"]').value.trim();
    var labels = [];
    if (row.querySelector('[data-l12-rule]')) labels.push('Condition');
    if (back.value) labels.push(back.value === ':stay' ? 'Stay' : 'Back to ' + back.selectedOptions[0].textContent);
    if (address) labels.push(address);
    state.textContent = labels.join(' · ');
  }
  function screen(row) {
    if (row.querySelector('details')) return;
    var details = document.createElement('details');
    var summary = document.createElement('summary');
    var state = document.createElement('span');
    state.setAttribute('data-flow-state', '');
    summary.appendChild(row.querySelector('[data-l12-screen-name]'));
    summary.appendChild(state);
    details.appendChild(summary);
    details.appendChild(row.querySelector('[name="report_name"]').closest('label'));
    var show = row.querySelector('[data-l12-show]');
    show.querySelector('legend').textContent = 'Show when';
    details.appendChild(show);
    row.querySelector('[name="quiz_end"]').parentNode.lastChild.nodeValue = ' End quiz here';
    while (row.firstChild) details.appendChild(row.firstChild);
    row.appendChild(details);
    refresh(row);
    details.addEventListener('toggle', function () {
      if (details.open) details.scrollIntoView({ block: 'nearest' });
    });
    row.addEventListener('input', function () { refresh(row); });
    row.addEventListener('change', function () { refresh(row); });
    new MutationObserver(function () { refresh(row); }).observe(show.querySelector('[data-l12-show-rows]'), { childList: true });
  }

  function link(row) {
    var who = row.querySelector('[name="who"]');
    if (who.hidden) return;
    var label = who.parentNode;
    label.firstChild.nodeValue = 'Audience';
    row.querySelector('.form-help').textContent = 'Returning visitors have saved progress.';
    row.querySelector('div.form-label').textContent = 'Site links';
    var bar = document.createElement('div');
    bar.className = 'lg-insp-chips';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Audience');
    function paint() {
      Array.prototype.forEach.call(bar.children, function (button, index) {
        button.setAttribute('aria-pressed', String(index === who.selectedIndex));
      });
    }
    Array.prototype.forEach.call(who.options, function (option) {
      var button = document.createElement('button');
      button.type = 'button';
      button.textContent = option.textContent;
      button.addEventListener('click', function () {
        who.value = option.value;
        who.dispatchEvent(new Event('change', { bubbles: true }));
      });
      bar.appendChild(button);
    });
    who.hidden = true;
    who.addEventListener('change', paint);
    label.after(bar);
    paint();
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
