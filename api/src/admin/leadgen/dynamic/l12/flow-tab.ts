import { escapeHtml } from "../../../templates/layout";
import { registerDynQuoteTab } from "../slots";

const FLOW_SCRIPT = `(function () {
  const root = document.querySelector('[data-l12-flow]');
  if (!root) return;
  const find = selector => root.querySelector(selector);
  const field = name => find('[name="' + name + '"]');
  const controls = find('fieldset');
  const rows = find('[data-l12-links]');
  const status = find('[data-l12-status]');
  const offer = field('force_offer');
  const testLink = field('test_link');
  const query = '?quote_id=' + encodeURIComponent(root.getAttribute('data-quote-id'));
  let nextId = 1;

  async function request(path, method, body) {
    const options = { method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
    if (body !== undefined) {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    const response = await fetch('/api/admin/leadgen/dyn/l12/' + path + query, options);
    const result = await response.json();
    if (!response.ok) {
      const messages = (result.issues || []).map(issue => issue.message);
      throw new Error(messages.join(' ') || result.error || 'Flow settings request failed.');
    }
    return result;
  }

  function addOption(select, value, label) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    select.appendChild(option);
  }

  async function loadOffers() {
    try {
      const response = await fetch('/api/admin/leadgen/dyn/l8/offers');
      if (response.status !== 200) return;
      const { items } = await response.json();
      for (const item of items) addOption(offer, item.id, item.name);
    } catch (error) {
      // The auction is also available on installations without product offers.
    }
  }

  function addSiteLink(row, screen, site) {
    const group = document.importNode(find('[data-l12-site-template]').content, true);
    const input = group.querySelector('input');
    const copy = group.querySelector('button');
    const path = site.slug ? '/lg/' + encodeURIComponent(site.slug) : '/lg';
    function update() {
      input.value = screen.value ? 'https://' + site.domain + path + '?lg_screen=' + encodeURIComponent(screen.value) : '';
      copy.disabled = !input.value;
    }
    update();
    screen.addEventListener('change', update);
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(input.value); } catch (error) { /* The link can still be copied by hand. */ }
    });
    row.querySelector('[data-l12-site-links]').appendChild(group);
  }

  function addRow(id, saved, screens, activations) {
    const row = document.createElement('div');
    row.className = 'card';
    row.setAttribute('data-l12-link', id);
    row.appendChild(document.importNode(find('[data-l12-row-template]').content, true));
    const screen = row.querySelector('[name="section"]');
    const who = row.querySelector('[name="who"]');
    for (const item of screens) addOption(screen, item.public_id, item.name);
    if (saved) {
      screen.value = saved.section;
      who.value = saved.who;
    }
    const helpId = 'l12-who-help-' + id;
    row.querySelector('.form-help').setAttribute('id', helpId);
    who.setAttribute('aria-describedby', helpId);
    for (const site of activations) addSiteLink(row, screen, site);
    row.querySelector('[data-l12-remove]').addEventListener('click', () => rows.removeChild(row));
    rows.appendChild(row);
  }

  function collectSettings() {
    const settings = { v: 1 };
    if (field('remember').checked) settings.remember = { days: Number(field('days').value) };
    const links = Array.from(rows.querySelectorAll('[data-l12-link]'), row => ({
      id: row.getAttribute('data-l12-link'),
      section: row.querySelector('[name="section"]').value,
      who: row.querySelector('[name="who"]').value
    }));
    if (links.length) settings.links = links;
    if (field('ads').checked) {
      const names = field('extra_click_ids').value.split(',').map(name => name.trim()).filter(Boolean);
      settings.ads = names.length ? { extra_click_ids: names } : {};
    }
    if (field('codes').checked) settings.codes = true;
    if (field('test_all').checked) settings.test_all = true;
    return settings;
  }

  function onAction(selector, action) {
    find(selector).addEventListener('click', async () => {
      controls.setAttribute('disabled', '');
      status.textContent = '';
      try {
        await action();
      } catch (error) {
        status.textContent = error.message;
      } finally {
        controls.removeAttribute('disabled');
      }
    });
  }

  async function loadFlow() {
    const { settings, screens, activations } = await request('flow', 'GET');
    field('remember').checked = Boolean(settings.remember);
    if (settings.remember) field('days').value = settings.remember.days;
    field('ads').checked = Boolean(settings.ads);
    if (settings.ads && settings.ads.extra_click_ids) field('extra_click_ids').value = settings.ads.extra_click_ids.join(', ');
    field('codes').checked = Boolean(settings.codes);
    field('test_all').checked = Boolean(settings.test_all);
    find('[data-l12-no-sites]').hidden = activations.length !== 0;
    for (const link of settings.links || []) addRow(link.id, link, screens, activations);
    find('[data-l12-add]').addEventListener('click', () => {
      while (rows.querySelector('[data-l12-link="k' + nextId + '"]')) nextId++;
      addRow('k' + nextId++, null, screens, activations);
    });
    offer.addEventListener('change', () => { testLink.value = ''; });
    onAction('[data-l12-test]', async () => {
      testLink.value = '';
      const result = await request('test-link', 'POST', offer.value ? { force_offer: offer.value } : {});
      if (result.links.length) testLink.value = result.links[0].url;
      else status.textContent = 'Turn the quote on for a site first.';
    });
    onAction('[data-l12-save]', async () => {
      await request('flow', 'PUT', collectSettings());
      status.textContent = 'Saved';
    });
    controls.removeAttribute('disabled');
  }

  loadFlow().catch(error => { status.textContent = error.message; });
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
      <option value="anyone">Anyone</option><option value="returning">A returning visitor</option>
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
