import type { AdminContext } from "../../offers-handlers";

export const settingsHtml = `
  <p class="form-help">Offers at 0% don't take part. The split picks among the rest; how many offers show follows this auction's display settings.</p>
  <div class="lg-scalars" data-l8-split-rows></div>
  <ul data-l8-split-members hidden></ul>
  <p class="alert alert-error" data-l8-split-error role="alert" hidden>Could not load auction offers. Reload the page to try again.</p>
  <a class="btn btn-sm btn-secondary" data-l8-split-link>Product offers in this auction</a>
  <script>
  (function () {
    var editor = document.getElementById('lg-auction-editor');
    var auctionId = encodeURIComponent(editor.getAttribute('data-auction-public-id'));
    var rows = editor.querySelector('[data-l8-split-rows]');
    var block = rows.closest('[data-dyn-values]');
    var members = block.querySelector('[data-l8-split-members]');
    var error = block.querySelector('[data-l8-split-error]');
    var saved = JSON.parse(block.getAttribute('data-dyn-values') || '{}');
    var auctionPath = '/admin/leadgen/dyn/l8/auctions/' + auctionId;
    var link = block.querySelector('[data-l8-split-link]');
    link.setAttribute('href', auctionPath);
    // Product offers use shares under every lead-gen winner logic.
    block.parentNode.appendChild(link);

    var labels = Object.create(null);
    function renderLeadgenOffers(offers) {
      var present = Object.create(null);
      offers.forEach(function (offer) {
        present[offer.id] = true;
        var label = labels[offer.id];
        if (label) {
          label.querySelector('.form-label').textContent = offer.name + ' share %';
          return;
        }

        label = document.createElement('label');
        label.className = 'form-group';
        var text = document.createElement('span');
        text.className = 'form-label';
        text.textContent = offer.name + ' share %';

        var input = document.createElement('input');
        input.className = 'form-input';
        input.setAttribute('type', 'number');
        input.setAttribute('min', '0');
        input.setAttribute('max', '100');
        input.setAttribute('step', 'any');
        input.setAttribute('name', offer.id);
        var share = saved && saved[offer.id];
        if (typeof share === 'number') { input.value = String(share); }

        label.appendChild(text);
        label.appendChild(input);
        rows.appendChild(label);
        labels[offer.id] = label;
      });
      Object.keys(labels).forEach(function (id) {
        if (!present[id]) {
          rows.removeChild(labels[id]);
          delete labels[id];
        }
      });
    }

    var requestVersion = 0;
    function refreshSplit() {
      var version = ++requestVersion;
      fetch('/api' + auctionPath + '/split', { credentials: 'same-origin', headers: { 'Accept': 'application/json' } })
        .then(function (response) {
          if (!response.ok) { throw new Error('Could not load auction offers'); }
          return response.json();
        })
        .then(function (data) {
          if (version !== requestVersion) { return; }
          renderLeadgenOffers(data.leadgen);
          members.textContent = '';
          data.members.forEach(function (member) {
            var item = document.createElement('li');
            item.textContent = member.name + ' \\u00b7 ' + member.share + ' %';
            members.appendChild(item);
          });
          members.hidden = data.members.length === 0;
          error.hidden = true;
        })
        .catch(function () {
          if (version === requestVersion) { error.hidden = false; }
        });
    }

    var picker = editor.querySelector('#lg-a-winner');
    var settingsTab = editor.querySelector('[data-tab="settings"]');
    function splitSelected() {
      return picker.value === block.getAttribute('data-dyn-winner');
    }
    function refreshIfSelected() {
      if (splitSelected()) { refreshSplit(); }
    }
    picker.addEventListener('change', refreshIfSelected);
    settingsTab.addEventListener('click', refreshIfSelected);
    editor.querySelector('#lg-a-save').addEventListener('click', function (event) {
      if (!splitSelected()) { return; }
      var invalid = rows.querySelector('input:invalid');
      if (!invalid) { return; }
      event.stopImmediatePropagation();
      if (!settingsTab.classList.contains('active')) { settingsTab.click(); }
      invalid.reportValidity();
    }, true);
    refreshSplit();
  }());
  </script>
`;

interface LeadgenShareOffer {
  id: string;
  name: string;
}

interface ProductShareMember {
  offer: string;
  name: string;
  share: number;
}

export async function getAuctionSplit(c: AdminContext): Promise<Response> {
  const db = c.env.DB;
  const auction = await db.prepare("SELECT id FROM leadgen_auctions WHERE public_id = ?")
    .bind(c.req.param("id") ?? "").first<{ id: number }>();
  if (!auction) return c.json({ error: "Not Found" }, 404);

  const [leadgen, members] = await Promise.all([
    db.prepare(`
      SELECT DISTINCT o.public_id AS id, o.offer_name AS name
      FROM leadgen_auction_offers ao
      JOIN leadgen_offers o ON o.id = ao.offer_id
      WHERE ao.auction_id = ?
      ORDER BY o.offer_name, o.public_id
    `).bind(auction.id).all<LeadgenShareOffer>(),
    db.prepare(`
      SELECT o.public_id AS offer, o.name, m.share
      FROM leadgen_dyn_auction_members m
      JOIN leadgen_dyn_product_offers o ON o.id = m.product_offer_id
      WHERE m.auction_id = ?
      ORDER BY m.position, o.public_id
    `).bind(auction.id).all<ProductShareMember>(),
  ]);

  return c.json({ leadgen: leadgen.results, members: members.results });
}
