import { escapeHtml } from "../../../templates/layout";
import { registerDynQuoteTab } from "../slots";

const FLOW_SCRIPT = `(function () {
  var root = document.querySelector('[data-l12-flow]');
  if (!root) return;
  function find(selector) { return root.querySelector(selector); }
  function field(name) { return find('[name="' + name + '"]'); }
  var controls = find('fieldset');
  var rows = find('[data-l12-links]');
  var screenRows = find('[data-l12-screens]');
  var versionRows = find('[data-l12-versions]');
  var prefillRows = find('[data-l12-prefill]');
  var status = find('[data-l12-status]');
  var offer = field('force_offer');
  var mark = field('mark');
  var testLink = field('test_link');
  var flowUrl = '/api/admin/leadgen/dyn/l12/flow?quote_id=' + encodeURIComponent(root.getAttribute('data-quote-id'));
  var nextId = 1;
  // The Back choice "Stay on this screen". Screen ids never contain a colon.
  var STAY = ':stay';
  // The screen names of the last saved screen rows, in the order sent, so that a
  // refused screen setting (path screens[i]...) names its screen.
  var sentScreens = [];

  function issueText(issue) {
    var at = /^screens\\[(\\d+)\\]/.exec(issue.path || '');
    var screen = at && sentScreens[Number(at[1])];
    return screen ? 'Screen "' + screen + '": ' + issue.message : issue.message;
  }

  function request(url, method, body) {
    var options = { method: method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
    if (body !== undefined) {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    return fetch(url, options).then(function (response) {
      return response.json().then(function (result) {
        if (!response.ok) {
          var messages = (result.issues || []).map(issueText);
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
    var screens = [];
    sentScreens = [];
    Array.prototype.forEach.call(screenRows.querySelectorAll('[data-l12-screen]'), function (row) {
      var entry = { section: row.getAttribute('data-l12-screen') };
      var back = row.querySelector('[name="back"]').value;
      var name = row.querySelector('[name="report_name"]').value.trim();
      var address = row.querySelector('[name="address"]').value.trim();
      if (back === STAY) entry.stay = true;
      else if (back) entry.back = back;
      if (name) entry.report_name = name;
      if (address) entry.address = address;
      if (back || name || address) {
        screens.push(entry);
        sentScreens.push(row.querySelector('[data-l12-screen-name]').textContent);
      }
    });
    if (screens.length) settings.screens = screens;
    var abNames = [];
    Array.prototype.forEach.call(versionRows.querySelectorAll('[data-l12-version]'), function (row) {
      var name = row.querySelector('[name="ab_name"]').value.trim();
      if (name) abNames.push({ variant: row.getAttribute('data-l12-version'), name: name });
    });
    if (abNames.length) settings.ab_names = abNames;
    var prefill = [];
    Array.prototype.forEach.call(prefillRows.querySelectorAll('[data-l12-prefill-row]'), function (row) {
      var param = row.querySelector('[name="prefill_param"]').value.trim();
      var question = row.querySelector('[name="prefill_question"]').value;
      if (param || question) prefill.push({ param: param, question: question });
    });
    if (prefill.length) settings.prefill = prefill;
    return settings;
  }

  function addScreenRow(screen, screens, saved) {
    var row = document.createElement('div');
    row.className = 'card';
    row.setAttribute('data-l12-screen', screen.public_id);
    row.appendChild(document.importNode(find('[data-l12-screen-template]').content, true));
    row.querySelector('[data-l12-screen-name]').textContent = screen.name;
    var back = row.querySelector('[name="back"]');
    back.setAttribute('aria-label', 'Back goes to from ' + screen.name);
    screens.forEach(function (item) {
      if (item.public_id !== screen.public_id) addOption(back, item.public_id, item.name);
    });
    addOption(back, STAY, 'Stay on this screen');
    var name = row.querySelector('[name="report_name"]');
    name.setAttribute('aria-label', 'Name in reports for ' + screen.name);
    var address = row.querySelector('[name="address"]');
    address.setAttribute('aria-label', 'Address name for ' + screen.name);
    if (saved) {
      if (saved.stay) back.value = STAY;
      else if (saved.back) back.value = saved.back;
      if (saved.report_name) name.value = saved.report_name;
      if (saved.address) address.value = saved.address;
    }
    screenRows.appendChild(row);
  }

  function addPrefillRow(questions, saved) {
    var row = document.createElement('div');
    row.className = 'card';
    row.setAttribute('data-l12-prefill-row', '');
    row.appendChild(document.importNode(find('[data-l12-prefill-template]').content, true));
    var question = row.querySelector('[name="prefill_question"]');
    questions.forEach(function (item) { addOption(question, item.id, item.label); });
    if (saved) {
      row.querySelector('[name="prefill_param"]').value = saved.param;
      var known = questions.some(function (item) { return item.id === saved.question; });
      if (!known) addOption(question, saved.question, 'Question no longer on this quote');
      question.value = saved.question;
    }
    row.querySelector('[data-l12-prefill-remove]').addEventListener('click', function () { prefillRows.removeChild(row); });
    prefillRows.appendChild(row);
  }

  function addVersionRow(version, saved) {
    var row = document.createElement('div');
    row.className = 'form-group';
    row.setAttribute('data-l12-version', version.public_id);
    row.appendChild(document.importNode(find('[data-l12-version-template]').content, true));
    row.querySelector('[data-l12-version-name]').textContent = version.funnel + ' - version ' + version.label;
    if (saved) row.querySelector('[name="ab_name"]').value = saved;
    versionRows.appendChild(row);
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
    var savedScreens = {};
    (settings.screens || []).forEach(function (screen) { savedScreens[screen.section] = screen; });
    screens.forEach(function (screen) { addScreenRow(screen, screens, savedScreens[screen.public_id]); });
    find('[data-l12-no-screens]').hidden = screens.length !== 0;
    var versions = result.versions || [];
    var savedNames = {};
    (settings.ab_names || []).forEach(function (row) { savedNames[row.variant] = row.name; });
    versions.forEach(function (version) { addVersionRow(version, savedNames[version.public_id]); });
    find('[data-l12-no-versions]').hidden = versions.length !== 0;
    var questions = result.questions || [];
    (settings.prefill || []).forEach(function (row) { addPrefillRow(questions, row); });
    find('[data-l12-no-questions]').hidden = questions.length !== 0;
    find('[data-l12-prefill-add]').addEventListener('click', function () { addPrefillRow(questions, null); });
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
    <h3 class="card-title">Screens</h3>
    <p class="form-help">Back goes to: the previous shown screen, or the screen you pick. Stay on this screen: no back button, and the browser Back button keeps the visitor on this screen. Name in reports: the value of the "Screen name for reports" variable on this screen. Address name: while this screen is on view, the page address ends with ?screen=name (lowercase letters, numbers and dashes).</p>
    <p class="form-help" data-l12-no-screens hidden>Place screens on the quote's pages to set them here.</p>
    <div data-l12-screens></div>
    <p class="form-help">Rule field "Opened with Back" (Yes or No): Yes while the visitor came to the screen with Back. A screen shown when it is Yes opens on Back even when it is skipped going forward.</p>
    <h3 class="card-title">A/B version names in reports</h3>
    <p class="form-help">The value of the "A/B version name for reports" variable for a visitor on this version. Left empty, it is the version label.</p>
    <p class="form-help" data-l12-no-versions hidden>Add a funnel to the quote to name its versions.</p>
    <div data-l12-versions></div>
    <h3 class="card-title">Fill answers from the link</h3>
    <p class="form-help">When the link has this parameter, its value fills the question if the question has no answer yet. Example: parameter email fills the Email question from a link ending in ?email=name@example.com. Hidden-typing questions are never filled.</p>
    <p class="form-help" data-l12-no-questions hidden>Place typed-answer questions on the quote's pages to fill them from the link.</p>
    <div data-l12-prefill></div>
    <div class="form-group"><button type="button" class="btn btn-secondary" data-l12-prefill-add>Add a link answer</button></div>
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
  <template data-l12-screen-template>
    <strong data-l12-screen-name></strong>
    <label class="form-label">Back goes to<select class="form-select" name="back">
      <option value="">Previous shown screen</option>
    </select></label>
    <label class="form-label">Name in reports<input class="form-input" type="text" name="report_name" maxlength="64"></label>
    <label class="form-label">Address name<input class="form-input" type="text" name="address" maxlength="40"></label>
  </template>
  <template data-l12-prefill-template>
    <label class="form-label">Link parameter name<input class="form-input" type="text" name="prefill_param" maxlength="40" aria-label="Link parameter name"></label>
    <label class="form-label">Question<select class="form-select" name="prefill_question" aria-label="Question"><option value="">Choose a question</option></select></label>
    <button type="button" class="btn btn-sm btn-secondary" data-l12-prefill-remove>Remove</button>
  </template>
  <template data-l12-version-template>
    <label class="form-label"><span data-l12-version-name></span><input class="form-input" type="text" name="ab_name" maxlength="64"></label>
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
