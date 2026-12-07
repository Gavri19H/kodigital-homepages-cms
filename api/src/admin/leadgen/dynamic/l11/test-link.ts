import type { DynAdminRoute } from "../../../../public/leadgen/dynamic/registry";
import { mintTestToken, testVisitSecret } from "../../../../public/leadgen/dynamic/shared/test-visit-server";
import { readJsonBody } from "../../offers-handlers";

const TEST_VISIT_PARAM = "lg_test";
const TEST_LINK_SECONDS = 7 * 24 * 60 * 60;

export const TEST_LINK_ROUTE: DynAdminRoute = {
  lane: "l11",
  method: "POST",
  path: "l11/quotes/:quote_id/test-link",
  async handler(c) {
    const db = c.env.DB;
    const quote = await db.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?")
      .bind(c.req.param("quote_id") ?? "").first<{ id: number }>();
    if (!quote) return c.text("Quote not found.", 404);

    const secret = await testVisitSecret(c.env);
    if (secret === null) return c.text("Test links need the signing key, which is missing here.", 503);
    const body = c.req.raw.body === null ? {} : await readJsonBody(c);
    if (body === null || (body.force_offer !== undefined && typeof body.force_offer !== "string")) {
      return c.text("Send test link options with an optional product offer ID.", 400);
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const forceOffer = body.force_offer || undefined;
    const token = await mintTestToken(secret, quote.id, { forceOffer }, nowSec);

    // Domain management permits multiple primary rows. Use the first active one per publication.
    const publications = await db.prepare(`
      SELECT sq.site_id AS site, d.hostname, sq.slug
      FROM leadgen_site_quotes sq
      JOIN domains d ON d.id = (
        SELECT id FROM domains WHERE site_id = sq.site_id AND is_primary = 1 AND status = 'active'
        ORDER BY id LIMIT 1
      )
      WHERE sq.quote_id = ? AND sq.enabled = 1 ORDER BY sq.site_id
    `).bind(quote.id).all<{ site: string; hostname: string; slug: string | null }>();
    const links = publications.results.map(({ site, hostname, slug }) => {
      const path = slug === null ? "/lg" : `/lg/${encodeURIComponent(slug)}`;
      return { site, url: `https://${hostname}${path}?${TEST_VISIT_PARAM}=${token}` };
    });
    return c.json({ links, expires_at: new Date((nowSec + TEST_LINK_SECONDS) * 1000).toISOString() });
  },
};

export function renderTestLink(): string {
  return `<section class="card" aria-labelledby="l11-test-title" data-l11-test-control>
  <h3 class="card-title" id="l11-test-title">Test link</h3>
  <p class="form-help">Visits through this link are marked as tests: Facebook shows them only in Test Events, Amplitude marks them, Loops sends only to test addresses, and Google Ads and AppLovin get nothing.</p>
  <div class="form-group" data-l11-offer-field>
    <label class="form-label" for="l11-test-offer">Force an offer</label>
    <select class="form-select" id="l11-test-offer"><option value="">Use the normal split</option></select>
    <span role="status" data-l11-offer-status></span>
  </div>
  <button type="button" class="btn btn-secondary" data-l11-make-link>Make a test link</button>
  <p role="status" data-l11-link-status></p>
  <ul data-l11-links></ul>
  <template><li><a target="_blank" rel="noopener noreferrer" style="overflow-wrap:anywhere"></a>
    <button type="button" class="btn btn-sm btn-outline">Copy</button></li></template>
</section>`;
}

export const TEST_LINK_SCRIPT = `(function () {
  const block = document.querySelector('[data-l11-test-control]');
  if (!block) return;
  const panel = block.closest('[data-l11-connectors]');
  if (!panel) return;
  const quote = encodeURIComponent(panel.getAttribute('data-quote-public-id'));
  const offer = block.querySelector('select');
  const make = block.querySelector('[data-l11-make-link]');
  const status = block.querySelector('[data-l11-link-status]');
  const links = block.querySelector('[data-l11-links]');
  let offersRequested = false;

  async function loadOffers() {
    if (offersRequested) return;
    offersRequested = true;
    const field = block.querySelector('[data-l11-offer-field]');
    const note = field.querySelector('[data-l11-offer-status]');
    note.textContent = '';
    try {
      const response = await fetch('/api/admin/leadgen/dyn/l8/offers');
      if (response.status === 404) {
        field.parentNode.removeChild(field);
        return;
      }
      if (!response.ok) throw new Error();
      const { items } = await response.json();
      for (const item of items) {
        if (item.status === 'archived') continue;
        const option = document.createElement('option');
        option.value = item.id;
        option.textContent = item.name;
        offer.appendChild(option);
      }
    } catch {
      offersRequested = false;
      note.textContent = 'Could not load product offers. Open the list to retry.';
    }
  }

  function addLink(url) {
    const row = document.importNode(block.querySelector('template').content, true);
    const anchor = row.querySelector('a');
    const address = new URL(url);
    anchor.setAttribute('href', url);
    anchor.textContent = address.host + address.pathname;
    row.querySelector('button').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(url);
        status.textContent = 'Link copied.';
      } catch {
        anchor.textContent = url;
        window.getSelection().selectAllChildren(anchor);
        status.textContent = 'Link selected. Copy the selected text.';
      }
    });
    links.appendChild(row);
  }

  const tab = document.querySelector('[data-tab="dyn-connectors"]');
  if (tab) tab.addEventListener('click', loadOffers);
  offer.addEventListener('focus', loadOffers);
  offer.addEventListener('click', loadOffers);
  offer.addEventListener('change', () => {
    links.textContent = '';
    status.textContent = '';
  });
  make.addEventListener('click', async () => {
    loadOffers();
    make.disabled = true;
    offer.disabled = true;
    links.textContent = '';
    status.textContent = '';
    try {
      const response = await fetch('/api/admin/leadgen/dyn/l11/quotes/' + quote + '/test-link', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(offer.value ? { force_offer: offer.value } : {})
      });
      if (!response.ok) {
        status.textContent = await response.text();
        return;
      }
      const result = await response.json();
      for (const link of result.links) addLink(link.url);
      status.textContent = result.links.length
        ? 'Links expire ' + new Date(result.expires_at).toLocaleString() + '.'
        : 'Publish this quote on a site with an active primary hostname to make a test link.';
    } catch {
      status.textContent = 'Could not make a test link. Try again.';
    } finally {
      make.disabled = false;
      offer.disabled = false;
    }
  });
})();`;
