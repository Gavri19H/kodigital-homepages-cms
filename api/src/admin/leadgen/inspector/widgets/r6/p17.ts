// Inspector widgets of full-editor slice P17 (registerInspectorWidget from "../../adapter"), imported by widgets/index.ts.
// Register only the ids listed in ./p17-ids.ts, in that order.
//
// Offer screens (traffic split, lead offer, product offer, the splits overview, product-offer split). Everything here
// reads the existing admin routes or drives the page's existing buttons. In the Studio, each offer screen's record has
// its own owner and records() provider (FULL-FJ, ruling C-22): "lead-offer", "traffic-split", "offer-banner" and
// "product-offer" (hostRecordsScript below); a field is collected only when the person changed it.
import { registerInspectorWidget } from "../../adapter";
import { IDS, P17_ACTIONS, P17_APPLE_PAY_WIDGET, P17_FIELD_WIDGET, P17_PROVIDERS, P17_VISITOR_WIDGET } from "./p17-ids";
import { trafficSplitActionsScript } from "./fm-traffic-split";

if (IDS.join() !== [P17_FIELD_WIDGET, P17_VISITOR_WIDGET, P17_APPLE_PAY_WIDGET].join()) throw new Error("P17 widget ids out of order");

const API = "/api/admin/leadgen";

// A table with a header row, built with DOM calls (each script below is its own function scope).
const tableHelper = String.raw`
  function p17Table(columns) {
    var table = document.createElement('table');
    table.className = 'table';
    var head = document.createElement('thead');
    var row = document.createElement('tr');
    columns.forEach(function (text) {
      var th = document.createElement('th');
      th.setAttribute('scope', 'col');
      th.textContent = text;
      row.appendChild(th);
    });
    head.appendChild(row);
    table.appendChild(head);
    var body = document.createElement('tbody');
    table.appendChild(body);
    return { table: table, body: body };
  }
`;

// Shared client helpers, the providers and the actions. Runs once, inside the inspector closure (widgetClientTable).
const shared = String.raw`
  var inspector = window.__LG_INSPECTOR__;
  var P = ${JSON.stringify(P17_PROVIDERS)};
  var A = ${JSON.stringify(P17_ACTIONS)};
  var api = ${JSON.stringify(API)};
  function p17Get(url, method, body) {
    var init = { method: method || 'GET', credentials: 'same-origin', headers: { 'Accept': 'application/json' } };
    if (body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
    // A page without fetch (a script-only host) reports the failed read instead of throwing out of the widget mount.
    if (typeof fetch !== 'function') return Promise.reject(new Error('The request failed.'));
    return fetch(url, init).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (json) {
        // A refused save names its reasons per field; "Validation failed" alone tells a person nothing.
        var reasons = !res.ok && json && json.fields ? Object.keys(json.fields).map(function (key) { return json.fields[key]; }).join(' ') : '';
        if (!res.ok) throw new Error(reasons || (json && typeof json.error === 'string' ? json.error : 'The request failed (' + res.status + ').'));
        return json;
      });
    });
  }
  function p17Path(re) {
    var match = String(window.location && window.location.pathname || '').match(re);
    return match ? decodeURIComponent(match[1]) : null;
  }
  function p17PathOf(path, re) {
    var match = String(path || '').match(re);
    return match ? decodeURIComponent(match[1]) : null;
  }
  function p17QuoteOf(link) {
    var match = String(link || '').match(/\/quotes\/([^/?#]+)/);
    return match ? decodeURIComponent(match[1]) : null;
  }
  function p17Str(v) { return typeof v === 'string' && v ? v : typeof v === 'number' ? String(v) : null; }
  // The record each screen edits: the lead offer, the traffic split (auction or its banner), the product offer.
  function p17OfferId(record) {
    return (record && (p17Str(record.public_id) || p17Str(record.id))) || p17Path(/\/admin\/leadgen\/offers\/([^/]+)\/edit/);
  }
  function p17AuctionId(record) {
    return (record && (p17Str(record.auction_public_id) || (/^lga/.test(record.public_id || '') ? record.public_id : null) ||
      p17Str(record.auction_id))) || p17Path(/\/admin\/leadgen\/auction\/([^/]+)\/edit/);
  }
  function p17ProductOfferId(record) {
    return (record && typeof record.id === 'string' && record.id) || p17Path(/\/admin\/leadgen\/dyn\/l8\/offers\/([^/]+)/);
  }
  function p17ProductSplitId() {
    return p17Path(/\/admin\/leadgen\/dyn\/l8\/auctions\/([^/]+)/);
  }
  // The funnels in view: the open funnel, or (Sections list, C-9) every funnel that uses the open section.
  function p17Quotes() {
    var root = document.querySelector('[data-insp-root]');
    var quote = root && root.getAttribute('data-insp-quote-id');
    if (quote) return Promise.resolve([quote]);
    var editor = document.getElementById('lg-section-editor');
    var section = editor && editor.getAttribute('data-section-public-id');
    if (!section) return Promise.resolve([]);
    return p17Get(api + '/sections/' + encodeURIComponent(section) + '/usage').then(function (res) {
      var seen = [];
      var usage = res && res.usage || {};
      (usage.variants || []).concat(usage.rules || []).forEach(function (item) {
        var id = item && (p17Str(item.quote_public_id) || p17QuoteOf(item.link));
        if (id && seen.indexOf(id) === -1) seen.push(id);
      });
      return seen;
    });
  }
  function p17QuoteDetails() {
    return p17Quotes().then(function (ids) {
      return Promise.all(ids.map(function (id) { return p17Get(api + '/quotes/' + encodeURIComponent(id)).catch(function () { return null; }); }));
    }).then(function (rows) { return rows.filter(Boolean); });
  }
  function p17Variants(quote) {
    var out = [];
    (quote.funnels || []).forEach(function (funnel) {
      (funnel.variants || []).forEach(function (variant) { out.push({ funnel: funnel, variant: variant }); });
    });
    return out;
  }
  function p17Status(field, text, refused) {
    var status = field.querySelector('[data-p17-status]');
    if (!status) {
      status = document.createElement('p');
      status.className = 'form-help';
      status.setAttribute('data-p17-status', '');
      status.setAttribute('role', 'status');
      field.appendChild(status);
    }
    status.setAttribute('role', refused ? 'alert' : 'status');
    status.textContent = text;
    return status;
  }
  function p17Field(id) { return document.querySelector('[data-insp-control="' + id + '"]'); }
  function p17Fail(error) { return [['Could not load', error && error.message || 'The request failed.']]; }

  // One cached, asynchronous readout per describe. The provider returns what it has; when a load finishes it
  // re-registers itself, which repopulates every field bound to it (engine readonly()).
  var p17Cache = {};
  // On a host whose record is not the offer itself (the Studio's screen host), the record comes from the funnels
  // in view: their versions' traffic split, its first lead offer, the product split and its first product offer.
  var p17ViewLoad = null;
  function p17ViewIds() {
    // FULL-FN (C-27): on its own CMS page (inspector/native-host.ts) a screen edits that page's record.
    if (inspector.nativePage) return Promise.resolve(inspector.nativePage.ids);
    if (p17ViewLoad) return p17ViewLoad;
    p17ViewLoad = p17Overview().then(function (o) {
      var lead = o.selected.filter(function (s) { return s.kind !== 'product'; })[0];
      var product = o.selected.filter(function (s) { return s.kind === 'product'; })[0];
      var offerHref = lead && lead.links.offers[0] && lead.links.offers[0].href;
      var ids = { auction: lead ? lead.auction_public_id : null, offer: offerHref ? p17PathOf(offerHref, /\/offers\/([^/]+)\/edit/) : null,
        productSplit: product ? product.auction_public_id : null, productOffer: null };
      // Checkouts name their product source in the section ({ source: { auction } } or { source: { offer } }).
      var found = ids.productSplit ? Promise.resolve() : p17CheckoutSource(o.quotes).then(function (source) {
        if (source && source.auction) ids.productSplit = source.auction;
        if (source && source.offer) ids.productOffer = source.offer;
      });
      return found.then(function () {
        if (ids.productOffer || !ids.productSplit) return ids;
        return p17Get(api + '/dyn/l8/auctions/' + encodeURIComponent(ids.productSplit) + '/members').then(function (m) {
          ids.productOffer = (m.members || [])[0] ? m.members[0].offer : null;
          return ids;
        }, function () { return ids; });
      });
    });
    p17ViewLoad.catch(function () { p17ViewLoad = null; });
    return p17ViewLoad;
  }
  // FULL-FN: the Studio inspector resolves its native offer panels to these records.
  inspector.offerViewIds = p17ViewIds;
  // The first checkout source among the sections of the funnels in view (GET /quotes/:id/structure, GET /sections/:id).
  function p17CheckoutSource(quotes) {
    return Promise.all(quotes.map(function (quote) {
      return p17Get(api + '/quotes/' + encodeURIComponent(quote.public_id) + '/structure').catch(function () { return {}; });
    })).then(function (trees) {
      var ids = [];
      trees.forEach(function (tree) {
        (JSON.stringify(tree).match(/lgs_[0-9A-Za-z]+/g) || []).forEach(function (id) { if (ids.indexOf(id) === -1) ids.push(id); });
      });
      return Promise.all(ids.map(function (id) {
        return p17Get(api + '/sections/' + encodeURIComponent(id)).catch(function () { return null; });
      }));
    }).then(function (sections) {
      for (var i = 0; i < sections.length; i++) {
        var text = sections[i] ? JSON.stringify(sections[i]) : '';
        var match = text.match(/\\?"source\\?":\{\\?"(auction|offer)\\?":\\?"(lg[a-z]+_[0-9A-Za-z]+)/);
        if (match) { var out = {}; out[match[1]] = match[2]; return out; }
      }
      return null;
    });
  }
  function p17Readout(describe, keyOf, load, empty, viewKind) {
    function provider(record, ctx) {
      var key = keyOf(record, ctx);
      if ((key === null || key === undefined) && viewKind) key = 'view';
      if (key === null || key === undefined) return empty === undefined ? { rows: [['Nothing to show yet', 'Save the record first']] } : empty;
      var slot = p17Cache[describe + ' ' + key];
      if (!slot) {
        slot = p17Cache[describe + ' ' + key] = { value: empty === undefined ? { rows: [['Loading…']] } : 'Loading…' };
        Promise.resolve().then(function () {
          if (key !== 'view') return load(key, record);
          return p17ViewIds().then(function (ids) {
            return ids[viewKind] ? load(ids[viewKind], null) : { rows: [['None in the funnels in view']] };
          });
        }).then(function (value) {
          slot.value = value;
        }, function (error) {
          slot.value = empty === undefined ? { rows: p17Fail(error) } : error.message;
        }).then(function () { inspector.readonly(describe, provider); });
      }
      return slot.value;
    }
    inspector.readonly(describe, provider);
  }

  // ---- Traffic split › Offers › Shares and caps at a glance -------------------------------------------
  p17Readout(P.splitSharesCaps, function (record) { return p17AuctionId(record); }, function (id) {
    var base = api + '/auctions/' + encodeURIComponent(id);
    return Promise.all([p17Get(base + '/offers'), p17Get(base + '/buckets').catch(function () { return { items: [] }; })])
      .then(function (res) {
        var offers = res[0].items || [];
        var shares = [];
        (res[1].items || []).forEach(function (bucket) { (bucket.shares || []).forEach(function (share) { shares.push(share); }); });
        var reads = shares.length ? shares.map(function (share) {
          return p17Get(base + '/rules?share=' + encodeURIComponent(share.public_id)).then(function (r) { return { name: share.name, rules: r.items || [] }; });
        }) : [p17Get(base + '/rules').then(function (r) { return { name: null, rules: r.items || [] }; })];
        return Promise.all(reads).then(function (lists) {
          var seen = {};
          var rows = [];
          offers.forEach(function (offer) {
            if (seen[offer.offer_id]) return;
            seen[offer.offer_id] = true;
            var parts = [];
            lists.forEach(function (list) {
              list.rules.forEach(function (rule) {
                (rule.tiers || []).forEach(function (tier, i) {
                  if ((tier.offer_ids || []).indexOf(offer.offer_id) !== -1) parts.push((list.name ? list.name + ' ' : '') + 'step ' + (i + 1));
                });
              });
            });
            var cap = offer.cap_today;
            parts.push(offer.cap_enabled && cap ? 'cap ' + cap.count + ' / ' + (cap.amount === null ? '—' : cap.amount) + ' today' +
              (cap.exceeded ? ' (capped)' : '') : 'no cap');
            rows.push([offer.offer_name || offer.offer_public_id, parts.join(' · ')]);
          });
          return { rows: rows.length ? rows : [['No offers in this split yet']] };
        });
      });
  }, undefined, 'auction');

  // ---- Lead offer readouts ---------------------------------------------------------------------------
  inspector.readonly(P.offerFacebook, function (record) {
    var token = document.querySelector('[data-lg-clickout-meta-status]');
    var tokenText = token ? (token.getAttribute('data-lg-clickout-meta-status') === 'token_installed' ? 'installed' : 'not installed')
      : 'checked on the server when the offer page opens';
    var last = record && record.clickout_meta_last_at;
    var lastText = last ? new Date(Number(last) * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC · ' +
      (record.clickout_meta_last_status || '') + (record.clickout_meta_last_detail ? ' · ' + record.clickout_meta_last_detail : '')
      : 'no click sent yet';
    return { rows: [['Server token', tokenText], ['Last click sent', lastText]] };
  });
  inspector.readonly(P.offerTestStatus, function (record) {
    var chip = document.querySelector('[data-pb-test-chip]');
    var status = (chip && chip.getAttribute('data-test-status')) || (record && record.last_test_status);
    return status === 'passed' ? 'Passed' : status === 'failed' ? 'Failed' : 'Not tested';
  });
  p17Readout(P.offerCap, function (record) { return p17OfferId(record); }, function (id) {
    return p17Get(api + '/offers/' + encodeURIComponent(id) + '/cap').then(function (res) {
      var cap = res.cap || {};
      var counter = cap.click_count + ' clicks · ' + cap.conversion_count + ' conversions';
      return { rows: [
        ['Counter for ' + cap.cap_date + ' (' + cap.timezone + ')', counter],
        ['State', !cap.cap_enabled ? 'No daily cap' : cap.exceeded ? 'Capped for today' : 'Under cap'],
      ] };
    });
  }, undefined, 'offer');
  p17Readout(P.offerUsage, function (record) { return p17OfferId(record); }, function (id) {
    return p17Get(api + '/offers/' + encodeURIComponent(id) + '/usage').then(function (res) {
      var usage = res.usage || {};
      var rows = [];
      (usage.kinds || []).forEach(function (kind) {
        (kind.items || []).forEach(function (item) { rows.push([item.name, kind.kind.replace(/_/g, ' ') + ' · ' + item.link]); });
      });
      if (!rows.length) rows.push(['Not used anywhere', 'can be deleted']);
      else if (usage.delete_eligibility && !usage.delete_eligibility.eligible) rows.push(['Delete', 'blocked while it is used']);
      return { rows: rows };
    });
  }, undefined, 'offer');

  // ---- Lead offer actions ----------------------------------------------------------------------------
  function p17Click(selector) {
    var el = document.querySelector(selector);
    if (!el || el.disabled) return false;
    el.click();
    return true;
  }
  function p17Go(url) { window.location.assign(url); }
  function p17Id(own, kind) {
    return own ? Promise.resolve(own) : p17ViewIds().then(function (ids) { return ids[kind]; }, function () { return null; });
  }
  inspector.action(A.offerPage, function (ctx) {
    var caption = (ctx.caption || '').trim();
    var field = p17Field(ctx.controlId);
    if (caption === '← Offers') { p17Go('/admin/leadgen/offers'); return; }
    if (caption === 'Save' && p17Click('#lg-editor-save')) return;
    return p17Id(p17OfferId(ctx.record), 'offer').then(function (id) { p17OfferPage(ctx, caption, field, id); });
  });
  function p17OfferPage(ctx, caption, field, id) {
    if (!id) { p17Status(field, 'No lead offer here yet.'); return; }
    if (caption === 'Save') { p17Go('/admin/leadgen/offers/' + encodeURIComponent(id) + '/edit'); return; }
    if (caption === 'Archive') {
      if (p17Click('#lg-editor-archive')) return;
      p17Get(api + '/offers/' + encodeURIComponent(id), 'PATCH', { status: 'archived' })
        .then(function () { p17Status(field, 'Archived.'); }, function (e) { p17Status(field, e.message, true); });
      return;
    }
    // Duplicate… and Delete… are the offers list's dialogs (name, placement and copy choices; the typed-name check).
    var kind = caption.indexOf('Duplicate') === 0 ? 'duplicate' : 'delete';
    if (p17Click('[data-offer-' + kind + '="' + id + '"]')) return;
    var name = ctx.record && ctx.record.offer_name;
    p17Go('/admin/leadgen/offers' + (name ? '?search=' + encodeURIComponent(name) : ''));
  }
  inspector.action(A.offerTestRun, function (ctx) {
    if (p17Click('#lg-test-run')) return;
    return p17Id(p17OfferId(ctx.record), 'offer').then(function (id) {
      if (id) p17Go('/admin/leadgen/offers/' + encodeURIComponent(id) + '/edit?tab=test');
      else p17Status(p17Field(ctx.controlId), 'No lead offer here yet.');
    });
  });
  inspector.action(A.offerSchema, function (ctx) {
    var caption = (ctx.caption || '').trim();
    var selector = caption === 'Save a new version' ? '#lg-schema-save' : caption === 'Copy as code' ? '#lg-schema-copy' : '[data-pb-open-test]';
    var own = document.querySelector(selector);
    if (own && own.disabled) return; // off while a version is stored: never another page
    if (p17Click(selector)) return;
    return p17Id(p17OfferId(ctx.record), 'offer').then(function (id) {
      if (id) p17Go('/admin/leadgen/offers/' + encodeURIComponent(id) + '/edit?tab=' + (selector === '[data-pb-open-test]' ? 'test' : 'payload'));
      else p17Status(p17Field(ctx.controlId), 'No lead offer here yet.');
    });
  });
  // From a test visit: the last 7 days of test visits of the funnels in view (or that use this offer); a pick
  // fills the test's sample answers (#lg-test-answers, the raw answers Send a test reads). Nothing is stored.
  inspector.action(A.offerTestVisit, function (ctx) {
    var field = p17Field(ctx.controlId);
    var id = p17OfferId(ctx.record);
    var status = p17Status(field, 'Loading test visits…');
    return p17Quotes().then(function (list) {
      if (list.length || !id) return list;
      return p17Get(api + '/offers/' + encodeURIComponent(id) + '/usage').then(function (res) {
        var out = [];
        ((res.usage || {}).kinds || []).forEach(function (kind) {
          (kind.items || []).forEach(function (item) {
            var quote = p17QuoteOf(item.link);
            if (quote && out.indexOf(quote) === -1) out.push(quote);
          });
        });
        return out;
      });
    }).then(function (list) {
      return Promise.all(list.map(function (quote) {
        return p17Get(api + '/dyn/l8/quotes/' + encodeURIComponent(quote) + '/test-visits').then(function (r) { return r.items || []; },
          function () { return []; });
      }));
    }).then(function (lists) {
      var visits = [].concat.apply([], lists).sort(function (a, b) { return b.created_at - a.created_at; });
      var menu = field.querySelector('[data-p17-visits]');
      if (!menu) { menu = document.createElement('ul'); menu.setAttribute('data-p17-visits', ''); field.appendChild(menu); }
      menu.textContent = '';
      status.textContent = visits.length ? 'Pick a visit:' : 'No test visit in the last 7 days.';
      visits.forEach(function (visit) {
        var item = document.createElement('li');
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-outline btn-sm';
        button.setAttribute('data-p17-visit', visit.id);
        button.textContent = new Date(visit.created_at * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC · ' +
          Object.keys(visit.answers || {}).length + ' answers';
        button.addEventListener('click', function () {
          var raw = document.getElementById('lg-test-answers');
          if (!raw) { status.textContent = 'Open the Test tab of this offer to use the visit.'; return; }
          raw.value = JSON.stringify(visit.answers || {}, null, 2);
          raw.dispatchEvent(new Event('input', { bubbles: true }));
          status.textContent = 'Sample answers filled from the visit.';
        });
        item.appendChild(button);
        menu.appendChild(item);
      });
    }).catch(function (e) { status.setAttribute('role', 'alert'); status.textContent = e.message; });
  });

  // ---- Lead offers and splits overview -----------------------------------------------------------------
  var p17OverviewLoad = null;
  function p17Overview() {
    if (p17OverviewLoad) return p17OverviewLoad;
    p17OverviewLoad = Promise.all([p17Get(api + '/dyn/l8/split-overview'), p17QuoteDetails()]).then(function (res) {
      var splits = res[0].splits || [];
      var quotes = res[1];
      var used = [];
      var versions = [];
      quotes.forEach(function (quote) {
        p17Variants(quote).forEach(function (pair) {
          var auction = pair.variant.auction_id;
          versions.push({ quote: quote, funnel: pair.funnel, variant: pair.variant, auction: auction });
          if (auction !== null && auction !== undefined && used.indexOf(auction) === -1) used.push(auction);
        });
      });
      return Promise.all(used.map(function (id) {
        return p17Get(api + '/auctions/' + encodeURIComponent(id)).catch(function () { return null; });
      })).then(function (auctions) {
        var publicIds = auctions.filter(Boolean).map(function (a) { return a.public_id; });
        var selected = splits.filter(function (s) { return publicIds.indexOf(s.auction_public_id) !== -1; });
        versions.forEach(function (v) {
          var auction = auctions.filter(function (a) { return a && a.id === v.auction; })[0];
          v.split = auction ? splits.filter(function (s) { return s.auction_public_id === auction.public_id; })[0] : null;
        });
        return { splits: splits, selected: selected, versions: versions, quotes: quotes };
      });
    });
    p17OverviewLoad.catch(function () { p17OverviewLoad = null; });
    return p17OverviewLoad;
  }
  function p17OverviewKey() {
    var root = document.querySelector('[data-insp-root]');
    return (root && root.getAttribute('data-insp-quote-id')) || 'section';
  }
  function p17Kind(split) {
    if (split.kind === 'product') return 'product-offer split';
    var buckets = split.buckets || [];
    return buckets.length ? buckets.length + ' bucket' + (buckets.length === 1 ? '' : 's') : 'no buckets';
  }
  p17Readout(P.overviewOffers, p17OverviewKey, function () {
    return p17Overview().then(function (o) {
      var rows = [];
      var seen = {};
      (o.selected.length ? o.selected : o.splits).forEach(function (split) {
        ((split.links || {}).offers || []).forEach(function (offer) {
          if (seen[offer.href]) return;
          seen[offer.href] = true;
          rows.push([offer.name, 'Open in the Lead offer editor › ' + offer.href]);
        });
      });
      return { rows: rows.length ? rows : [['No lead offer in these splits']] };
    });
  });
  p17Readout(P.overviewSplits, p17OverviewKey, function () {
    return p17Overview().then(function (o) {
      var rows = o.splits.map(function (split) {
        return [split.name + (o.selected.indexOf(split) !== -1 ? ' (used here)' : ''), p17Kind(split) + ' · ' + split.links.split];
      });
      return { rows: rows.length ? rows : [['No traffic split yet']] };
    });
  });
  p17Readout(P.overviewAnswers, p17OverviewKey, function () {
    return p17Overview().then(function (o) {
      // L9b-08 GET /dyn/l8/quotes/:quote_id/answer-buckets: the values each bucket compares, per funnel.
      return Promise.all(o.quotes.map(function (quote) {
        return p17Get(api + '/dyn/l8/quotes/' + encodeURIComponent(quote.public_id) + '/answer-buckets').catch(function () { return { fields: [] }; });
      })).then(function (lists) {
        var labels = {};
        o.splits.forEach(function (split) {
          (split.buckets || []).forEach(function (bucket) {
            (bucket.fields || []).forEach(function (f) { labels[f.field] = f.label; });
          });
        });
        var rows = [];
        lists.forEach(function (list) {
          (list.fields || []).forEach(function (f) {
            (f.values || []).forEach(function (value) {
              rows.push([f.section_name || labels[f.field] || f.field, (f.answer_labels && f.answer_labels[String(value)]) ||
                labels[f.field] || f.field, String(value)]);
            });
          });
        });
        return { rows: rows.length ? rows : [['No bucket reads an answer']] };
      });
    });
  });
  p17Readout(P.overviewRules, p17OverviewKey, function () {
    return p17Overview().then(function (o) {
      var rows = [];
      o.selected.forEach(function (split) {
        (split.buckets || []).forEach(function (bucket) {
          rows.push([bucket.name, (bucket.fields || []).map(function (f) { return f.label + ' ' + f.op + ' ' + (f.values || []).join(', '); })
            .join(' and ') + ' · edit in Who goes where']);
        });
        rows.push([split.name + ' rules', 'edit in Rules › ' + split.links.funnel_rules]);
      });
      return { rows: rows.length ? rows : [['No split used here', 'set one in Screens › Settings']] };
    });
  });
  p17Readout(P.overviewVersion, p17OverviewKey, function () {
    return p17Overview().then(function (o) {
      var names = o.versions.map(function (v) {
        return (v.split ? v.split.name : 'No split') + ' (' + (v.funnel.funnel_name || 'funnel') + ' › ' + (v.variant.variant_label || 'version') + ')';
      });
      return names.length ? names.join('; ') + ' (set in Screens › Settings)' : 'No funnel version in view';
    });
  }, '');
  inspector.action(A.overviewLinks, function (ctx) {
    var caption = (ctx.caption || '').trim();
    var field = p17Field(ctx.controlId);
    return p17Overview().then(function (o) {
      var lead = o.selected.filter(function (s) { return s.kind !== 'product'; })[0] || o.splits.filter(function (s) { return s.kind !== 'product'; })[0];
      var product = o.selected.filter(function (s) { return s.kind === 'product'; })[0] || o.splits.filter(function (s) { return s.kind === 'product'; })[0];
      var url = null;
      if (/^Open the Auction/.test(caption)) url = lead && lead.links.split;
      else if (/^Try a visitor/.test(caption)) url = lead && lead.links.split + '?tab=simulator';
      else if (/^Open the Lead offer/.test(caption)) url = lead && lead.links.offers[0] && lead.links.offers[0].href;
      else if (/^Funnel rules/.test(caption)) url = lead && lead.links.funnel_rules;
      else if (/^Product-offer split/.test(caption)) url = product && product.links.split;
      if (url) p17Go(url);
      else p17Status(field, 'No such split yet.');
    }, function (e) { p17Status(field, e.message, true); });
  });

  // ---- Product offer -----------------------------------------------------------------------------------
  p17Readout(P.productPeers, function (record) { return p17ProductOfferId(record); }, function (id) {
    return p17Get(api + '/dyn/l8/offers/' + encodeURIComponent(id)).then(function (doc) {
      var rows = [];
      (doc.split || []).forEach(function (split) {
        (split.offers || []).forEach(function (peer) { rows.push([peer.name + ' · ' + split.auction.name, 'share ' + peer.share + ' %']); });
        (split.gaps || []).forEach(function (gap) {
          (gap.missing || []).forEach(function (m) { rows.push([m.name, 'has no "' + gap.list_name + '" list · Add the missing lists there ›']); });
        });
      });
      return { rows: rows.length ? rows : [['Not in a traffic split with other offers']] };
    });
  }, undefined, 'productOffer');
  p17Readout(P.productReady, function (record) { return p17ProductOfferId(record); }, function (id) {
    return p17Get(api + '/dyn/l8/offers/' + encodeURIComponent(id) + '/ready').then(function (res) {
      var rows = (res.rows || []).map(function (row) {
        var short = {
          'Every plan has a provider price ID': 'Plan price IDs',
          'Stripe price and coupon IDs found in Stripe': 'Stripe IDs',
          'PayPro products found in PayPro': 'PayPro products',
          'App plan IDs known to the app': 'App plan IDs',
          "Visitor's email asked before the checkout": 'Email before checkout',
          'Price lists match the other offers in the split': 'Price lists'
        };
        var detail = row.detail;
        if (detail === 'This offer is outside a traffic split.') detail = 'No split';
        if (detail === "Checked in the funnel's Check before publishing.") detail = 'Check before publishing';
        if (row.ok == null && /^Checked in the .* ID check/.test(detail)) detail = 'Check IDs';
        return [short[row.check] || row.check, (row.ok === false ? 'No · ' : row.ok === true ? '' : 'Unchecked · ') + detail, ...(row.fix ? [row.fix] : [])];
      });
      return { rows: rows.length ? rows : [['Nothing to check']] };
    });
  }, undefined, 'productOffer');
  var p17Links = {};
  function p17LinkProvider(record) {
    var own = p17ProductOfferId(record);
    if (own) return p17Links[own] || '';
    for (var k in p17Links) return p17Links[k];
    return '';
  }
  inspector.readonly(P.productTestLink, p17LinkProvider);
  inspector.action(A.productForce, function (ctx) {
    return p17Id(p17ProductOfferId(ctx.record), 'productOffer').then(function (id) { return p17Force(ctx, id); });
  });
  function p17Force(ctx, id) {
    var field = p17Field(ctx.controlId);
    var caption = (ctx.caption || '').trim();
    if (!id) { p17Status(field, 'No product offer here yet.'); return; }
    if (caption === 'Copy') {
      var link = p17Links[id];
      if (!link) { p17Status(field, 'Make the test link first.'); return; }
      return Promise.resolve(navigator.clipboard && navigator.clipboard.writeText(link)).then(function () { p17Status(field, 'Copied.'); },
        function () { p17Status(field, 'Copy failed. Select the link and copy it.', true); });
    }
    var status = p17Status(field, 'Making the link…');
    return p17QuoteDetails().then(function (quotes) {
      var quote = quotes[0];
      if (!quote) throw new Error('Open this offer from a funnel to make its test link.');
      return p17Get(api + '/dyn/l8/test-link', 'POST', { quote: quote.public_id, mark: true, force: id });
    }).then(function (res) {
      p17Links[id] = res.url;
      inspector.readonly(P.productTestLink, p17LinkProvider);
      status.textContent = res.warning ? res.warning : 'Valid for 7 days.';
    }).catch(function (e) { status.setAttribute('role', 'alert'); status.textContent = e.message; });
  }

  // ---- Product-offer split › Try a visitor › Why this offer ------------------------------------------------
  var p17Why = { rows: [['Try a visitor to see why']] };
  function p17WhyProvider() { return p17Why; }
  inspector.readonly(P.productSplitWhy, p17WhyProvider);
  function p17ExplainTry() {
    return p17Id(p17ProductSplitId(), 'productSplit').then(function (split) { if (split) return p17ExplainSplit(split); });
  }
  function p17ExplainSplit(split) {
    var key = document.getElementById('l8-visitor');
    // One visitor key for the page's own Try and this explanation, so both read the same pick.
    if (key && !key.value.trim()) key.value = 'try' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
    var body = { country: (document.getElementById('l8-country') || {}).value || '', state: (document.getElementById('l8-state') || {}).value || '',
      visitor: key ? key.value : '' };
    var base = api + '/dyn/l8/auctions/' + encodeURIComponent(split);
    return Promise.all([p17Get(base + '/members'), p17Get(base + '/try', 'POST', body)]).then(function (res) {
      var members = res[0].members || [];
      var answer = res[1];
      var names = {};
      members.forEach(function (m) { names[m.offer] = m.name; });
      var excluded = answer.excluded || [];
      var out = excluded.map(function (x) { return (names[x.offer] || x.offer) + ' (' + x.reason + ')'; });
      var left = members.filter(function (m) { return !excluded.some(function (x) { return x.offer === m.offer; }); });
      var arms = { split: 'selected by share', only_one: 'the only offer left', forced: 'forced', fixed: 'fixed offer' };
      p17Why = { rows: [
        ['1 · Rules', out.length ? 'left out ' + out.join(', ') : 'no rule left out an offer for ' + (body.country || 'any country') + (body.state ? ' / ' + body.state : '')],
        ['2 · Offers left', left.map(function (m) { return m.name + ' ' + m.share + ' %'; }).join(', ') || 'none'],
        ['3 · Picked', answer.offer ? answer.offer.name + ', ' + (arms[answer.arm] || answer.arm) : 'no offer for this visitor'],
      ] };
    }, function (e) { p17Why = { rows: p17Fail(e) }; }).then(function () { inspector.readonly(P.productSplitWhy, p17WhyProvider); });
  }
  inspector.p17ExplainTry = p17ExplainTry;
  document.addEventListener('submit', function (event) {
    if (event.target && event.target.id === 'l8-try-form') p17ExplainTry();
  }, true);
`;

// r6-p17: config.path = one stored path of the record (text, or chips through options/stored); config.via = a chips
// picker that mirrors another control (a pick presses that control's option, so only that control writes);
// config.view = a screen-only switch that shows the element it names; config.display = read-only chips that show the
// saved value (and follow the control config.follows names on screen). Collect writes config.path only when changed.
const fieldScript = String.raw`
  function p17Mirror(id, label) {
    var target = p17Field(id);
    var button = target && target.querySelector('[data-insp-option="' + label + '"]');
    if (button) button.click();
    return !!button;
  }
  // RULING C-32 ("Keys for: Test / Live"): the pick chooses which key set the Keys rows show and which one their
  // Replace / Remove write (the page's own writeKey reads each row's data-l8-key when clicked). The set's own key is
  // "<mode>_<shared name>"; with none saved the checkout uses the shared key, and the row says so. Never the mode.
  function p17KeySetStatus(info) {
    return info.last4 ? ' \u00b7 …' + info.last4 : '';
  }
  // One line; the date is its title and opens under it on a tap, Enter or Space.
  function p17KeySetShow(status, own, shared) {
    var info = own || shared;
    status.setAttribute('role', 'status');
    if (!info) { if (status.textContent !== 'Not set') status.textContent = 'Not set'; return; }
    var text = (own ? 'Set' : 'Shared key') + p17KeySetStatus(info);
    var date = info.updated_at ? 'Updated ' + info.updated_at : '';
    var line = status.querySelector('summary');
    if (line && line.textContent === text && line.title === date) return;
    status.textContent = date ? '' : text;
    if (!date) return;
    var more = document.createElement('details');
    more.className = 'builder-more';
    line = document.createElement('summary');
    line.textContent = text;
    line.title = date;
    more.appendChild(line);
    more.appendChild(document.createTextNode(date));
    status.appendChild(more);
  }
  function p17KeySet(mode, offerId) {
    var keys = document.querySelector('[data-l8-keys]');
    if (!keys || (mode !== 'test' && mode !== 'live')) return;
    keys.setAttribute('data-p17-key-set', mode);
    var rows = Array.prototype.slice.call(keys.querySelectorAll('[data-l8-key]'));
    rows.forEach(function (row) {
      if (!row.hasAttribute('data-p17-key-shared')) row.setAttribute('data-p17-key-shared', row.getAttribute('data-l8-key'));
      row.setAttribute('data-l8-key', mode + '_' + row.getAttribute('data-p17-key-shared'));
      var label = row.querySelector('.form-label');
      if (label) label.textContent = label.textContent.replace(/\s*\((test|live)\)\s*$/, '');
    });
    if (!offerId) return;
    if (!keys.p17KeyWatch && typeof MutationObserver === 'function') {
      // After the page's writeKey: the date of the saved key, or what the checkout uses once the set's own key is gone.
      // Only the row it wrote: a refusal in another row stays.
      keys.p17KeyWatch = new MutationObserver(function (changes) {
        if (keys.p17KeyRefresh) return;
        var stale = rows.filter(function (row) {
          var status = row.querySelector('[data-l8-key-status]');
          return status && !status.firstElementChild && /^(Set|Not set)/.test(status.textContent)
            && changes.some(function (change) { return status.contains(change.target); });
        });
        if (stale.length) p17KeySetRefresh(keys, stale, offerId);
      });
      rows.forEach(function (row) {
        var status = row.querySelector('[data-l8-key-status]');
        if (status) keys.p17KeyWatch.observe(status, { childList: true, characterData: true, subtree: true });
      });
    }
    p17KeySetRefresh(keys, rows, offerId);
  }
  function p17KeySetRefresh(keys, rows, offerId) {
    var ask = keys.p17KeyAsk = (keys.p17KeyAsk || 0) + 1;
    rows.forEach(function (row) { row.p17KeyAsk = ask; });
    p17Get(api + '/dyn/vault/product_offer/' + encodeURIComponent(offerId)).then(function (entries) {
      var byName = {};
      (entries || []).forEach(function (entry) { byName[entry.name] = entry; });
      keys.p17KeyRefresh = true;
      rows.forEach(function (row) {
        var status = row.querySelector('[data-l8-key-status]');
        if (!status || row.p17KeyAsk !== ask) return;
        var own = byName[row.getAttribute('data-l8-key')];
        var shared = byName[row.getAttribute('data-p17-key-shared')];
        var remove = row.querySelector('[data-l8-action="remove-key"]');
        if (remove) remove.hidden = !own;
        p17KeySetShow(status, own, shared);
      });
    }, function () {}).then(function () { keys.p17KeyRefresh = false; });
  }
  inspector.widget('${P17_FIELD_WIDGET}', {
    mount: function (slot, ctx) {
      var config = ctx.config || {};
      var label = slot.closest('[data-insp-control]').querySelector('.form-label');
      var name = label ? label.textContent.trim() : '';
      var view = { config: config, controlId: ctx.controlId };
      slot.p17 = view;
      slot.textContent = '';
      if (config.view) {
        var toggle = document.createElement('label');
        toggle.className = 'lg-insp-toggle';
        var box = view.box = document.createElement('input');
        box.type = 'checkbox';
        box.setAttribute('role', 'switch');
        box.setAttribute('aria-label', name);
        box.addEventListener('change', function () {
          var target = document.querySelector(config.view);
          if (target) target.hidden = !box.checked;
          if (target && box.checked && target.scrollIntoView) target.scrollIntoView({ block: 'nearest' });
        });
        toggle.appendChild(box);
        slot.appendChild(toggle);
        return;
      }
      if (config.options) {
        var group = document.createElement('div');
        group.className = 'studio-segmented lg-insp-chips';
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', name);
        view.press = function (option) {
          view.buttons.forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-p17-option') === option)); });
        };
        view.buttons = config.options.map(function (option) {
          var button = document.createElement('button');
          button.type = 'button';
          button.textContent = option;
          button.setAttribute('data-p17-option', option);
          button.setAttribute('aria-pressed', 'false');
          button.addEventListener('click', function () {
            if (config.keySet) {
              view.picked = option;
              view.press(option);
              var mode = config.stored[config.options.indexOf(option)];
              try { sessionStorage.setItem('offer-keys:' + view.offerId, mode); } catch (_) {}
              p17KeySet(mode, view.offerId);
              return;
            }
            if (config.display) return;
            if (config.via) { if (p17Mirror(config.via, option)) view.press(option); return; }
            view.press(option);
            inspector.onInput(ctx.controlId);
          });
          if (config.display) { button.disabled = true; button.setAttribute('aria-disabled', 'true'); }
          group.appendChild(button);
          return button;
        });
        slot.appendChild(group);
        if (config.keySet) {
          var keyNote = document.createElement('p');
          keyNote.className = 'form-help';
          keyNote.setAttribute('data-p17-key-set-note', '');
          keyNote.textContent = 'Changes keys only. Set offer mode in Plans.';
          slot.appendChild(keyNote);
        }
        if (config.display) {
          // C-14: one key set serves test and live, so this shows the mode and Plans › Mode changes it.
          var note = document.createElement('p');
          note.className = 'form-help';
          note.setAttribute('data-p17-display-note', '');
          note.textContent = 'These keys are used in test and live. Change the mode in Plans › Mode.';
          slot.appendChild(note);
          if (config.follows) {
            document.addEventListener('click', function (event) {
              var picked = event.target && event.target.closest ? event.target.closest('[data-insp-option]') : null;
              var field = picked && picked.closest('[data-insp-control]');
              if (!field || field.getAttribute('data-insp-control') !== config.follows || picked.disabled) return;
              var option = picked.getAttribute('data-insp-option');
              if (config.options.indexOf(option) !== -1) view.press(option);
            }, true);
          }
        }
        return;
      }
      var input = view.input = document.createElement('input');
      input.className = 'form-input';
      input.type = 'text';
      input.setAttribute('aria-label', name);
      input.addEventListener('input', function () { inspector.onInput(ctx.controlId); });
      slot.appendChild(input);
    },
    populate: function (record, slot) {
      var view = slot.p17;
      var config = view.config;
      if (config.view) {
        var target = document.querySelector(config.view);
        view.box.checked = !!target && !target.hidden;
        return;
      }
      if (config.keySet) {

        view.offerId = record && record.id;
        var mode = view.picked ? config.stored[config.options.indexOf(view.picked)] : record && record.mode;
        try { if (!view.picked) mode = sessionStorage.getItem('offer-keys:' + view.offerId) || mode; } catch (_) {}
        var at = config.stored.indexOf(mode);
        view.press(at === -1 ? null : config.options[at]);
        if (at !== -1) p17KeySet(mode, view.offerId);
        return;
      }
      var value = record ? readPath(record, config.path) : undefined;
      if (view.buttons) {
        var index = config.stored.indexOf(value);
        view.loadedOption = index === -1 ? null : config.options[index];
        view.press(view.loadedOption);
      } else {
        view.input.value = typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value);
        view.loadedText = view.input.value;
      }
    },
    collect: function (scratch, slot) {
      var view = slot.p17;
      var config = view.config;
      if (config.view || config.via || config.display || config.keySet) return; // keySet never writes (C-14)
      if (view.buttons) {
        var pressed = view.buttons.filter(function (b) { return b.getAttribute('aria-pressed') === 'true'; })[0];
        var option = pressed ? pressed.getAttribute('data-p17-option') : null;
        if (option === null || option === view.loadedOption) return;
        writePath(scratch, config.path, config.stored[config.options.indexOf(option)]);
        return;
      }
      if (view.input.value === view.loadedText) return;
      writePath(scratch, config.path, view.input.value);
    },
  });
`;

// r6-p17-2: Try a visitor › Visitor. One row per fact of the simulator's request context (#lg-sim-context JSON);
// editing a row rewrites that JSON (the next Try sends it). It never writes the split.
const visitorScript = tableHelper + String.raw`
  var p17Facts = [['state', 'State'], ['device', 'Device'], ['os', 'OS'], ['utm_source', 'UTM Source']];
  var p17Choices = { device: ['', 'mobile', 'tablet', 'desktop'], os: ['', 'ios', 'android', 'windows', 'macos', 'linux'] };
  window.__LG_INSPECTOR__.widget('${P17_VISITOR_WIDGET}', {
    mount: function (slot) {
      slot.textContent = '';
      var parts = p17Table(['Fact', 'Value']);
      var inputs = {};
      var writing = false;
      function context() { return document.getElementById('lg-sim-context'); }
      function read() {
        var el = context();
        try { var parsed = el && el.value.trim() ? JSON.parse(el.value) : {}; return parsed && typeof parsed === 'object' ? parsed : {}; }
        catch (e) { return null; }
      }
      function write() {
        var el = context();
        if (!el) return;
        var current = read() || {};
        p17Facts.forEach(function (fact) {
          var value = inputs[fact[0]].value.trim();
          if (value) current[fact[0]] = value; else delete current[fact[0]];
        });
        el.value = Object.keys(current).length ? JSON.stringify(current) : '';
        writing = true;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        writing = false;
      }
      function sync() {
        var current = read();
        if (!current) return;
        p17Facts.forEach(function (fact) {
          var value = current[fact[0]];
          inputs[fact[0]].value = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
        });
      }
      p17Facts.forEach(function (fact) {
        var row = document.createElement('tr');
        var name = document.createElement('td');
        name.textContent = fact[1];
        var cell = document.createElement('td');
        var input;
        if (p17Choices[fact[0]]) {
          input = document.createElement('select');
          input.className = 'form-select';
          p17Choices[fact[0]].forEach(function (choice) {
            var option = document.createElement('option');
            option.value = choice;
            option.textContent = choice || 'Any';
            input.appendChild(option);
          });
          input.addEventListener('change', write);
        } else {
          input = document.createElement('input');
          input.className = 'form-input';
          input.type = 'text';
          input.addEventListener('input', write);
        }
        input.setAttribute('aria-label', fact[1]);
        input.setAttribute('data-p17-fact', fact[0]);
        inputs[fact[0]] = input;
        cell.appendChild(input);
        row.appendChild(name);
        row.appendChild(cell);
        parts.body.appendChild(row);
      });
      slot.appendChild(parts.table);
      var el = context();
      if (el) el.addEventListener('input', function () { if (!writing) sync(); });
      slot.p17Visitor = { sync: sync };
    },
    populate: function (record, slot) { slot.p17Visitor.sync(); },
    collect: function () {},
  });
`;

// r6-p17-3: Payment › Apple Pay domain file, per site. Same data and PUT as the Apple Pay page (l10/apple-pay.ts):
// Sites (one row per site: Serve on this site + whether the file is served), File text from Stripe, Save file.
const applePayScript = tableHelper + String.raw`
  window.__LG_INSPECTOR__.widget('${P17_APPLE_PAY_WIDGET}', {
    mount: function (slot) {
      slot.textContent = '';
      var url = ${JSON.stringify(API)} + '/dyn/l10/site-files';
      var parts = p17Table(['Site', 'Serve file', 'File']);
      var body = parts.body;
      var label = document.createElement('label');
      label.className = 'form-label';
      label.appendChild(document.createTextNode('Stripe file text'));
      var text = document.createElement('textarea');
      text.className = 'form-textarea';
      text.rows = 4;
      text.setAttribute('maxlength', '20000');
      text.setAttribute('placeholder', 'Paste the file text Stripe gives you');
      text.setAttribute('data-p17-file-text', '');
      label.appendChild(text);
      var save = document.createElement('button');
      save.type = 'button';
      save.className = 'btn btn-primary';
      save.textContent = 'Save file';
      save.setAttribute('data-p17-save-file', '');
      var status = document.createElement('p');
      status.setAttribute('role', 'status');
      var saved = { body: '', sites: [] };
      var baseline;
      var unsure;
      function snapshot(data) {
        return JSON.stringify([data.body, data.sites.filter(function (site) { return site.enabled; }).map(function (site) { return site.siteId; }).sort()]);
      }
      function dirty() {
        return baseline && (text.value !== saved.body.replace(/\r\n?/g, '\n') ||
          Array.from(body.querySelectorAll('input')).some(function (box) { return box.checked !== box.defaultChecked; }));
      }
      window.addEventListener('beforeunload', function (event) {
        if (slot.isConnected && dirty()) { event.preventDefault(); event.returnValue = ''; }
      });
      function request(method, payload) {
        var init = { method: method, credentials: 'same-origin', headers: { 'Accept': 'application/json' } };
        if (payload) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(payload); }
        if (typeof fetch !== 'function') return Promise.reject(new Error('The file could not be loaded. Try again.'));
        return fetch(url, init).then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (json) {
            if (!res.ok) throw { refused: res.status >= 400 && res.status < 500 };
            if (method === 'GET' && !Array.isArray(json.sites)) throw new Error();
            return json;
          });
        });
      }
      function draw(data) {
        saved = data;
        baseline = snapshot(data);
        text.value = saved.body;
        body.textContent = '';
        (data.sites || []).forEach(function (site) {
          var row = document.createElement('tr');
          var name = document.createElement('td');
          name.textContent = site.hosts && site.hosts[0] || site.name;
          var serve = document.createElement('td');
          var box = document.createElement('input');
          box.type = 'checkbox';
          box.setAttribute('role', 'switch');
          box.setAttribute('aria-label', 'Serve on ' + name.textContent);
          box.setAttribute('data-p17-site', site.siteId);
          box.defaultChecked = box.checked = !!site.enabled;
          box.addEventListener('click', function (event) {
            if (text.value !== saved.body.replace(/\r\n?/g, '\n') && !confirm('Apply this unsaved file to the changed selection?')) event.preventDefault();
          });
          serve.appendChild(box);
          var file = document.createElement('td');
          file.textContent = site.enabled && saved.body ? 'served' : 'not served';
          row.appendChild(name); row.appendChild(serve); row.appendChild(file);
          body.appendChild(row);
        });
      }
      function load() {
        status.setAttribute('role', 'status'); status.textContent = 'Loading…';
        return request('GET').then(function (data) { draw(data); status.textContent = ''; }, function (e) { status.setAttribute('role', 'alert'); status.textContent = 'Could not load the file. Try again.'; });
      }
      async function store() {
        if (save.disabled || !baseline) return;
        if (!text.value.trim()) { status.setAttribute('role', 'alert'); status.textContent = 'Paste the file text from Stripe.'; text.focus(); return Promise.resolve(); }
        var ids = Array.prototype.filter.call(body.querySelectorAll('[data-p17-site]'), function (b) { return b.checked; })
          .map(function (b) { return b.getAttribute('data-p17-site'); });
        var value = text.value === saved.body.replace(/\r\n?/g, '\n') ? saved.body : text.value;
        save.disabled = true;
        status.setAttribute('role', 'status'); status.textContent = 'Saving…';
        var boxes = Array.from(body.querySelectorAll('input'));
        boxes.concat(text).forEach(function (box) { box.disabled = true; });
        var next = JSON.stringify([ids.length ? value : '', ids.sort()]);
        try {
          var latest = await request('GET');
          if (snapshot(latest) === unsure) {
            baseline = unsure;
            saved = latest;
            unsure = null;
          }
          if (snapshot(latest) !== baseline) {
            status.setAttribute('role', 'alert');
            status.textContent = 'Changed in another window. Copy your change, reload, then save again.';
            return;
          }
          if (next !== baseline) {
            unsure = next;
            try {
              await request('PUT', { body: value, site_ids: ids });
            } catch (error) {
              if (error.refused) {
                unsure = null;
                status.setAttribute('role', 'alert');
                status.textContent = 'Not saved. Try again.';
                return;
              }
            }
            latest = await request('GET');
            if (snapshot(latest) !== next) throw new Error();
          }
          unsure = null;
          draw(latest);
          status.textContent = 'Saved';
        } catch (_) {
          status.setAttribute('role', 'alert');
          status.textContent = 'Save not confirmed. Try again.';
        } finally {
          boxes.concat(text).forEach(function (box) { box.disabled = false; });
          save.disabled = false;
          if (document.activeElement === document.body) save.focus();
        }
      }
      save.addEventListener('click', store);
      slot.appendChild(parts.table);
      slot.appendChild(label);
      slot.appendChild(save);
      slot.appendChild(status);
      slot.p17ApplePay = { load: load, store: store, ready: load() };
    },
    populate: function () {},
    collect: function () {},
  });
`;

// FULL-FJ (ruling C-22). The Studio screen host's offer records: one records() provider per owner, each reading the
// record of the funnels in view (the open funnel, or per C-9 on the Sections list the funnels that use the section;
// p17ViewIds) through the same route that record's own editor saves. Nothing is read before an offer screen opens; an
// unchanged record is never written; a save sends only the changed keys (the product offer PUT takes the whole
// document, and its store writes nothing it did not change: l8/store.ts saveProductOffer).
const hostRecordsScript = String.raw`
  (function p17HostRecords() {
    // FULL-FN (C-27): the offer screens moved to their own pages (native-host.ts), where these owners edit the page's
    // record; in the Studio the Checkout's payment-method readouts read the product offer. Nothing is read before a
    // field of the owner is shown.
    if (!inspector || !inspector.records || !document.querySelector('[data-insp-screens]')) return;
    function own(object, key) { return object != null && Object.prototype.hasOwnProperty.call(object, key); }
    // Top-level keys of the changed paths, each with its value in the edited record (null when the edit removed it).
    function changedKeys(record, paths) {
      var body = {};
      paths.forEach(function (path) {
        var key = String(path).split('.')[0];
        body[key] = own(record, key) ? record[key] : null;
      });
      return body;
    }
    function register(owner, def) {
      var id = null;
      var why = 'Loading ' + def.noun + '…';
      var loading = null;
      function read() {
        if (loading) return loading;
        loading = p17ViewIds().then(function (ids) {
          id = ids && ids[def.kind] || null;
          if (!id) { why = 'The funnels here use no ' + def.noun + '.'; return null; }
          return p17Get(def.url(id)).then(def.read);
        }).catch(function (error) {
          loading = null;
          why = 'Could not load the ' + def.noun + ': ' + (error && error.message || 'the request failed.');
          return null;
        });
        return loading;
      }
      var provider = {
        label: def.label, read: read,
        write: function (record, paths) {
          if (!paths.length) return;
          if (!id) throw new Error(why);
          var body = def.body(record, paths);
          if (!body || !Object.keys(body).length) return;
          // Edits of the page's older form of this same record go in the same request (native-host.ts).
          var together = inspector.saveWithPageForm && inspector.saveWithPageForm(owner, body, paths);
          return (together || p17Get(def.url(id), def.method, body)).then(function (reply) {
            // FULL-FN: the page's own (hidden) inputs for the written keys now show the saved value.
            if (inspector.afterRecordWrite) inspector.afterRecordWrite(owner, record, paths);
            return reply;
          });
        }
      };
      Object.defineProperty(provider, 'why', { get: function () { return why; } });
      // After the Studio wraps records() to track its owners (as widgets/checkout.ts does).
      Promise.resolve().then(function () { inspector.records(owner, provider); });
    }
    // Lead offer › the offer row: GET /offers/:id, PATCH /offers/:id with the changed columns only.
    // Brief step 31: a cleared text box stores null, as the offer's own form sends a cleared field (never "").
    register('lead-offer', {
      label: 'Lead offer', noun: 'lead offer', kind: 'offer', method: 'PATCH',
      url: function (id) { return api + '/offers/' + encodeURIComponent(id); },
      read: function (body) { return body; },
      body: function (record, paths) {
        var body = changedKeys(record, paths);
        Object.keys(body).forEach(function (key) { if (body[key] === '') body[key] = null; });
        return body;
      }
    });
    // Traffic split › Settings: GET /auctions/:id, PATCH /auctions/:id with the changed settings only.
    register('traffic-split', {
      label: 'Traffic split settings', noun: 'traffic split', kind: 'auction', method: 'PATCH',
      url: function (id) { return api + '/auctions/' + encodeURIComponent(id); },
      read: function (body) { return body; },
      body: changedKeys
    });
    // Traffic split › Card look: GET/PUT /auctions/:id/banner (the record the split's own banner form saves).
    register('offer-banner', {
      label: 'Traffic split card look', noun: 'traffic split', kind: 'auction', method: 'PUT',
      url: function (id) { return api + '/auctions/' + encodeURIComponent(id) + '/banner'; },
      read: function (body) {
        return { banner_config_json: body.banner_config_json === undefined ? null : body.banner_config_json };
      },
      body: function (record, paths) {
        var body = {};
        paths.forEach(function (path) {
          var key = String(path).split('.')[0];
          if (key === 'banner_config_json') body.banner_config_json = record.banner_config_json || null;
        });
        return body;
      }
    });
    // Product offer: GET /dyn/l8/offers/:id (the document plus its read-only split peers), PUT the edited document.
    register('product-offer', {
      label: 'Product offer', noun: 'product offer', kind: 'productOffer', method: 'PUT',
      url: function (id) { return api + '/dyn/l8/offers/' + encodeURIComponent(id); },
      read: function (body) {
        var doc = {};
        Object.keys(body || {}).forEach(function (key) { if (key !== 'split') doc[key] = body[key]; });
        return doc;
      },
      body: function (record) { return record; }
    });
  }());
`;

registerInspectorWidget({
  id: P17_FIELD_WIDGET,
  lane: "9b",
  // Each use declares its one path (config.path); switches and mirrors own none.
  owns: [],
  // FULL-FJ: each offer screen's own records() provider; FULL-FM: the traffic split screen's action buttons
  // (./fm-traffic-split.ts) use the shared helpers above.
  source: { kind: "script", html: () => "", script: shared + hostRecordsScript + trafficSplitActionsScript + fieldScript },
});
registerInspectorWidget({ id: P17_VISITOR_WIDGET, lane: "9b", owns: [], source: { kind: "script", html: () => "", script: visitorScript } });
registerInspectorWidget({ id: P17_APPLE_PAY_WIDGET, lane: "9b", owns: [], source: { kind: "script", html: () => "", script: applePayScript } });
