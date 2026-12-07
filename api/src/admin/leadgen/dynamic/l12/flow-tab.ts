import { escapeHtml } from "../../../templates/layout";
import { registerDynQuoteTab } from "../slots";

const FLOW_SCRIPT = `(function () {
  var root = document.querySelector('[data-l12-flow]');
  if (!root) return;
  function find(selector) { return root.querySelector(selector); }
  function field(name) { return find('[name="' + name + '"]'); }
  var controls = find('fieldset');
  var rows = find('[data-l12-links]');
  var status = find('[data-l12-status]');
  var offer = field('force_offer');
  var mark = field('mark');
  var testLink = field('test_link');
  var flowUrl = '/api/admin/leadgen/dyn/l12/flow?quote_id=' + encodeURIComponent(root.getAttribute('data-quote-id'));
  var nextId = 1;

  function request(url, method, body) {
    var options = { method: method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
    if (body !== undefined) {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    return fetch(url, options).then(function (response) {
      return response.json().then(function (result) {
        if (!response.ok) {
          var messages = (result.issues || []).map(function (issue) { return issue.message; });
          throw new Error(messages.join(' ') || result.error || 'Flow settings request failed.');
        }
        return result;
      });
    });
  }

  function addOption(select, value, label) {
    var option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    select.appendChild(option);
  }

  function loadOffers() {
    return fetch('/api/admin/leadgen/dyn/l8/offers').then(function (response) {
      if (response.status !== 200) return;
      return response.json().then(function (result) {
        result.items.forEach(function (item) {
          if (item.status === 'active') addOption(offer, item.id, item.name);
        });
      });
    }).catch(function () {
      // The auction is also available on installations without product offers.
    });
  }

  function addSiteLink(row, screen, site) {
    var group = document.importNode(find('[data-l12-site-template]').content, true);
    var input = group.querySelector('input');
    var copy = group.querySelector('button');
    var path = site.slug ? '/lg/' + encodeURIComponent(site.slug) : '/lg';
    function update() {
      input.value = screen.value ? 'https://' + site.domain + path + '?lg_screen=' + encodeURIComponent(screen.value) : '';
      copy.disabled = !input.value;
    }
    update();
    screen.addEventListener('change', update);
    copy.addEventListener('click', function () {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(input.value).catch(function () { /* The link can still be copied by hand. */ });
      }
    });
    row.querySelector('[data-l12-site-links]').appendChild(group);
  }

  function addRow(id, saved, screens, activations) {
    var row = document.createElement('div');
    row.className = 'card';
    row.setAttribute('data-l12-link', id);
    row.appendChild(document.importNode(find('[data-l12-row-template]').content, true));
    var screen = row.querySelector('[name="section"]');
    var who = row.querySelector('[name="who"]');
    screens.forEach(function (item) { addOption(screen, item.public_id, item.name); });
    if (saved) {
      screen.value = saved.section;
      who.value = saved.who;
    }
    var helpId = 'l12-who-help-' + id;
    row.querySelector('.form-help').setAttribute('id', helpId);
    who.setAttribute('aria-describedby', helpId);
    activations.forEach(function (site) { addSiteLink(row, screen, site); });
    row.querySelector('[data-l12-remove]').addEventListener('click', function () { rows.removeChild(row); });
    rows.appendChild(row);
  }

  function collectSettings() {
    var settings = { v: 1 };
    if (field('remember').checked) settings.remember = { days: Number(field('days').value) };
    var links = Array.prototype.map.call(rows.querySelectorAll('[data-l12-link]'), function (row) {
      return {
        id: row.getAttribute('data-l12-link'),
        section: row.querySelector('[name="section"]').value,
        who: row.querySelector('[name="who"]').value
      };
    });
    if (links.length) settings.links = links;
    if (field('ads').checked) {
      var names = field('extra_click_ids').value.split(',').map(function (name) { return name.trim(); }).filter(Boolean);
      settings.ads = names.length ? { extra_click_ids: names } : {};
    }
    if (field('codes').checked) settings.codes = true;
    if (field('test_all').checked) settings.test_all = true;
    return settings;
  }

  function showError(error) { status.textContent = error.message; }
  function clearTestLink() { testLink.value = ''; }

  function onAction(selector, action) {
    find(selector).addEventListener('click', function () {
      controls.setAttribute('disabled', '');
      status.textContent = '';
      Promise.resolve().then(action).catch(showError).then(function () {
        controls.removeAttribute('disabled');
      });
    });
  }

  function showFlow(result) {
    var settings = result.settings;
    var screens = result.screens;
    var activations = result.activations;
    field('remember').checked = Boolean(settings.remember);
    if (settings.remember) field('days').value = settings.remember.days;
    field('ads').checked = Boolean(settings.ads);
    if (settings.ads && settings.ads.extra_click_ids) field('extra_click_ids').value = settings.ads.extra_click_ids.join(', ');
    field('codes').checked = Boolean(settings.codes);
    field('test_all').checked = Boolean(settings.test_all);
    find('[data-l12-no-sites]').hidden = activations.length !== 0;
    (settings.links || []).forEach(function (link) { addRow(link.id, link, screens, activations); });
    find('[data-l12-add]').addEventListener('click', function () {
      while (rows.querySelector('[data-l12-link="k' + nextId + '"]')) nextId++;
      addRow('k' + nextId++, null, screens, activations);
    });
    mark.addEventListener('change', clearTestLink);
    offer.addEventListener('change', clearTestLink);
    onAction('[data-l12-test]', function () {
      clearTestLink();
      var quote = root.closest('[data-quote-public-id]').getAttribute('data-quote-public-id');
      var body = { quote: quote, mark: mark.checked };
      if (offer.value) body.force = offer.value;
      return request('/api/admin/leadgen/dyn/l8/test-link', 'POST', body).then(function (link) {
        testLink.value = link.url;
      });
    });
    onAction('[data-l12-save]', function () {
      return request(flowUrl, 'PUT', collectSettings()).then(function () { status.textContent = 'Saved'; });
    });
    controls.removeAttribute('disabled');
  }

  request(flowUrl, 'GET').then(showFlow).catch(showError);
  loadOffers();
})();`;

export function registerL12FlowTab(): void {
  registerDynQuoteTab({
    lane: "l12",
    key: "flow",
    label: "Flow",
    render: async ({ quoteId }) => `<section data-l12-flow data-quote-id="${escapeHtml(quoteId)}">
  <fieldset class="card" disabled>
    <div class="form-group">
      <label class="form-label"><input type="checkbox" name="remember"> Remember progress — a returning visitor continues where they stopped</label>
      <label class="form-label" for="l12-days">Keep progress for (days)</label>
      <input class="form-input" id="l12-days" name="days" type="number" min="1" max="365" step="1" value="30">
    </div>
    <h3 class="card-title">Links to a screen</h3>
    <div data-l12-links></div>
    <p class="form-help" data-l12-no-sites hidden>Turn the quote on for a site to get its link.</p>
    <div class="form-group"><button type="button" class="btn btn-secondary" data-l12-add>Add a link</button></div>
    <div class="form-group">
      <label class="form-label"><input type="checkbox" name="ads"> Keep ad details for 90 days (first and latest ad, Facebook, Google, TikTok and AppLovin click ids)</label>
      <label class="form-label" for="l12-extra-click-ids">Extra click id names</label>
      <input class="form-input" id="l12-extra-click-ids" name="extra_click_ids" type="text" aria-describedby="l12-click-help">
      <p class="form-help" id="l12-click-help">Separate URL parameter names with commas, e.g. msclkid.</p>
    </div>
    <div class="form-group"><label class="form-label"><input type="checkbox" name="codes"> Apply codes from the link (promo, coupon, ref)</label></div>
    <div class="form-group">
      <label class="form-label"><input type="checkbox" name="test_all"> Treat every visit as a test</label>
      <label class="form-label"><input type="checkbox" name="mark" checked> Mark as a test visit</label>
      <label class="form-label" for="l12-offer">Force a product offer</label>
      <select class="form-select" id="l12-offer" name="force_offer"><option value="">Use the auction</option></select>
      <button type="button" class="btn btn-secondary" data-l12-test>Make a test link</button>
      <label class="form-label" for="l12-test-link">Test link</label>
      <input class="form-input" id="l12-test-link" name="test_link" type="url" readonly aria-describedby="l12-test-validity">
      <p class="form-help" id="l12-test-validity">Valid for 7 days.</p>
    </div>
    <button type="button" class="btn btn-primary" data-l12-save>Save flow settings</button>
  </fieldset>
  <p data-l12-status role="status"></p>
  <template data-l12-row-template>
    <label class="form-label">Screen<select class="form-select" name="section" aria-label="Screen"></select></label>
    <label class="form-label">Who can open it<select class="form-select" name="who" aria-label="Who can open it">
      <option value="returning">A returning visitor</option><option value="anyone">Anyone</option>
    </select></label>
    <p class="form-help">A returning visitor = someone with saved progress on this device. Anyone = opens this screen even without earlier answers.</p>
    <div data-l12-site-links></div>
    <button type="button" class="btn btn-sm btn-secondary" data-l12-remove>Remove</button>
  </template>
  <template data-l12-site-template>
    <div class="form-group">
      <label class="form-label">Link<input class="form-input" type="url" readonly></label>
      <button type="button" class="btn btn-sm btn-secondary">Copy link</button>
    </div>
  </template>
</section>`,
    script: FLOW_SCRIPT,
  });
}
